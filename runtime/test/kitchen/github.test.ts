import { isTemporary } from "../../src/kitchen/host-temporary.ts";
import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { blobLog, whatFailed } from "../../src/code-host/github/ci.ts";
import { checksOf, issueOfBranch } from "../../src/code-host/github/github.ts";
import { dependsOn } from "../../src/shared/dependencies.ts";
import { githubCodeHost } from "../../src/code-host/github/github.ts";
import { mainFacts } from "../../src/kitchen/gestures.ts"; import { gestures } from "../../src/code-host/registry.ts"; import { ghCli, type Gh } from "../../src/code-host/github/gh.ts";
import { readState, ticketText } from "../../src/ticket-store/github/github.ts";
import { decide } from "../../src/kitchen/decide.ts";
import { repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

test("a ticket waits for every ticket its body says it depends on, is blocked by, or comes after", () => {
  assert.deepEqual(dependsOn("Part of #4497. Blocked by #4481 and #4498: take it once both are merged."), [4481, 4498]);
  assert.deepEqual(dependsOn("Depends on #12\nSee #7 for context.\nAfter #3, #4."), [12, 3, 4]);
  assert.deepEqual(dependsOn("Epic: #5\nCloses #9"), []);
});

test("a phrase that only describes a dependency declares none: inline code, a fenced block, a quote, the middle of a sentence", () => {
  assert.deepEqual(dependsOn("It reads `Blocked by #12` as a dependency."), []);
  assert.deepEqual(dependsOn("Example:\n```\nDepends on #12\nAfter #3\n```\nDone."), []);
  assert.deepEqual(dependsOn("> Depends on #12\n  > After #3"), []);
  assert.deepEqual(dependsOn("The ticket is blocked by #12 sometimes, and waits for #13, or comes after #14."), []);
  assert.deepEqual(dependsOn("- Blocked by #5\n1. After #6\nText.\n```\nx\n```\nDepends on #7"), [5, 6, 7]);
});

test("adding a label the repo does not have creates it and retries; a second failure is thrown", async () => {
  const known = new Set<string>();
  const calls: string[][] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    if (args[0] === "label") { known.add(String(args[2])); return ""; }
    const add = args[args.indexOf("--add-label") + 1]?.split(",") ?? [];
    if (add.some((name) => !known.has(name))) throw new Error("label not found");
    return "";
  };
  await gestures(gh, "o/r").labels(7, ["parked:chef", "approved"], ["in-pass"]);
  assert.ok(known.has("approved"));
  assert.equal(calls.filter((c) => c[0] === "issue").length, 2);
  const broken = async (args: string[]) => { if (args[0] === "issue") throw new Error("boom"); return ""; };
  await assert.rejects(gestures(broken, "o/r").labels(7, ["approved"]), /boom/);
});

test("a PR whose GitHub Actions workflow still runs is pending even when every check so far is green; another app's queued suite is ignored (#4589)", () => {
  const green = { state: "SUCCESS", contexts: { nodes: [{ __typename: "CheckRun", name: "plan", status: "COMPLETED", conclusion: "SUCCESS" }] } };
  const claude = { status: "QUEUED", app: { slug: "claude" } };
  assert.deepEqual(checksOf(green, [{ status: "IN_PROGRESS", app: { slug: "github-actions" } }, claude]), { checks: "pending", failing: [], suite: true });
  assert.deepEqual(checksOf(green, [{ status: "COMPLETED", app: { slug: "github-actions" } }, claude]), { checks: "success", failing: [] });
  assert.deepEqual(checksOf(green), { checks: "success", failing: [] });
});

test("a red verdict carries when its last check ended, a check run's or a commit status's (#6139)", () => {
  const nodes = [{ __typename: "CheckRun", name: "tests runtime", status: "COMPLETED", conclusion: "FAILURE", completedAt: "2026-12-21T17:18:00Z" }, { __typename: "StatusContext", context: "deploy", state: "SUCCESS", createdAt: "2026-12-21T17:17:00Z" }];
  assert.deepEqual(checksOf({ state: "FAILURE", contexts: { nodes } }), { checks: "failure", failing: ["tests runtime"], redAt: Date.parse("2026-12-21T17:18:00Z") });
});

test("a workflow that ended in failure makes the CI red while another run is still queued, never pending (#6271)", () => {
  const nodes = [{ __typename: "CheckRun", name: "tests", status: "COMPLETED", conclusion: "FAILURE", completedAt: "2026-12-22T23:00:00Z" }, { __typename: "CheckRun", name: "ticket-git-macos", status: "QUEUED", conclusion: null }];
  const verdict = checksOf({ state: "PENDING", contexts: { nodes } }, [{ status: "QUEUED", app: { slug: "github-actions" } }]);
  assert.deepEqual(verdict, { checks: "failure", failing: ["tests"], redAt: Date.parse("2026-12-22T23:00:00Z") });
  assert.equal(checksOf({ state: "PENDING", contexts: { nodes: [nodes[1] as never] } }, [{ status: "QUEUED", app: { slug: "github-actions" } }]).checks, "pending");
});

test("a red check whose rerun of the same name is queued is not final: pending, while another name queued stays red (#6271)", () => {
  const red = { __typename: "CheckRun", name: "tests", status: "COMPLETED", conclusion: "FAILURE", completedAt: "2026-12-22T23:00:00Z" };
  const suites = [{ status: "QUEUED", app: { slug: "github-actions" } }];
  assert.equal(checksOf({ state: "PENDING", contexts: { nodes: [red, { __typename: "CheckRun", name: "tests", status: "QUEUED", conclusion: null }] } }, suites).checks, "pending");
  assert.equal(checksOf({ state: "PENDING", contexts: { nodes: [red, { ...red, conclusion: "SUCCESS", completedAt: "2026-12-22T23:30:00Z" }] } }, []).checks, "success");
  assert.equal(checksOf({ state: "PENDING", contexts: { nodes: [red, { __typename: "CheckRun", name: "ticket-git-macos", status: "QUEUED", conclusion: null }] } }, suites).checks, "failure");
});

test("an unfinished Actions suite is flagged even when a check run also reads unfinished, so the runs' verdict can apply (#5497)", () => {
  const stale = { state: "PENDING", contexts: { nodes: [{ __typename: "CheckRun", name: "build", status: "IN_PROGRESS", conclusion: null }] } };
  assert.deepEqual(checksOf(stale, [{ status: "IN_PROGRESS", app: { slug: "github-actions" } }]), { checks: "pending", failing: [], suite: true });
});

test("a `gh` that exits before reading its input is a failed call, not a crash of the kitchen", { skip: posixOnly("the fake gh is a #!/bin/sh script") }, async (t) => {
  const gh = join(repertoireTemporaire(t), "gh");
  writeFileSync(gh, "#!/bin/sh\necho refused >&2\nexit 1\n");
  chmodSync(gh, 0o755);
  // More than a pipe holds: the write is still pending when `gh` is gone.
  await assert.rejects(ghCli(gh, process.env)(["api", "graphql"], "x".repeat(4 * 1024 * 1024)), /gh api graphql: refused/);
});

test("a `gh` that never answers is stopped at its time limit and fails as a temporary error: it never freezes the turn (#5977)", { skip: posixOnly("the fake gh is a #!/bin/sh script") }, async (t) => {
  const gh = join(repertoireTemporaire(t), "gh");
  writeFileSync(gh, "#!/bin/sh\nexec sleep 60\n");
  chmodSync(gh, 0o755);
  const started = Date.now();
  await assert.rejects(ghCli(gh, { ...process.env, BRIGADE_GH_LIMIT_SECONDS: "0.3" })(["api", "graphql"]), (error: Error) => /^gh api graphql: timed out after 0\.3 s/.test(error.message) && isTemporary(error));
  assert.ok(Date.now() - started < 10_000);
});

test("readState tells a split epic and the children it names, and lists the epic branches; an epic branch maps to its issue (#4697, #5020)", async () => {
  const node = (number: number, labels: string[], comments: string[]) => ({ number, title: "t", body: "", authorAssociation: "OWNER", labels: { nodes: labels.map((name) => ({ name })) }, comments: { nodes: comments.map((body) => ({ body })) } });
  const answer = { data: { repository: {
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(7, ["epic"], ["hello", "Split by the manager into #8."]), node(9, ["epic"], [])] },
    pullRequests: { nodes: [{ number: 50, headRefName: "epic/7", mergeable: "MERGEABLE", commits: { nodes: [] } }] },
    refs: { nodes: [{ name: "7" }] },
  } } };
  const state = await readState(async () => JSON.stringify(answer), "o/r");
  assert.deepEqual(state.issues.map((one) => one.split), [true, undefined]);
  assert.deepEqual(state.issues.map((one) => one.children), [[8], undefined]);
  assert.deepEqual(state.epicBranches, [7]);
  assert.equal(state.prs[0]?.issue, 7);
  assert.equal(issueOfBranch("epic/12"), "12");
  assert.equal(issueOfBranch("cook/12"), "12");
});

test("a failed job whose log can't be read is reported from its check-run annotations; cancelled jobs and gates are left out (#4724)", async () => {
  const runs = [
    { name: "tests", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/11" },
    { name: "tests-b", conclusion: "cancelled", html_url: "https://github.com/o/r/actions/runs/1/job/12" },
    { name: "gates", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/13" },
  ];
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/7")) return JSON.stringify({ head: { sha: "abc" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: runs });
    if (args[0] === "run") throw new Error("failed to get run log: zip: not a valid zip file");
    if (path.includes("check-runs/11/annotations")) return JSON.stringify([{ path: "test/garde.ts", start_line: 96, message: "guard failed" }]);
    if (path.includes("check-runs/12/annotations")) return JSON.stringify([{ message: 'The strategy configuration was canceled because "tests" failed' }]);
    throw new Error(`unexpected ${path}`);
  };
  assert.deepEqual(await gestures(gh, "o/r").failedLogs(7), [{ name: "tests", conclusion: "failure", url: "https://github.com/o/r/actions/runs/1/job/11", log: "test/garde.ts:96: guard failed" }]);
});

test("a red `gates` job alone is read: its steps and its whole log reach the cook (#6284, #6330)", async () => {
  const log = Array.from({ length: 100 }, (_, i) => `gates\tTest\tline ${i + 1}`).join("\n");
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/7")) return JSON.stringify({ head: { sha: "abc" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "gates", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/13" }] });
    if (path.endsWith("actions/jobs/13")) return JSON.stringify({ steps: [{ name: "Checkout", conclusion: "success" }, { name: "Test", conclusion: "failure" }] });
    if (args[0] === "run") return log;
    throw new Error(`unexpected ${path}`);
  };
  const [job, ...more] = await gestures(gh, "o/r").failedLogs(7);
  assert.equal(more.length, 0);
  assert.equal(job?.name, "gates");
  assert.equal(job?.steps, "Checkout success; Test failure");
  assert.equal(job?.log, ["== Test ==", ...Array.from({ length: 100 }, (_, i) => `line ${i + 1}`)].join("\n"));
});

test("`gates` is read when the other red job only says it was cancelled: the failed jobs are never listed empty (#6325)", async () => {
  const runs = [
    { name: "tests", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/11" },
    { name: "gates", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/13" },
  ];
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/7")) return JSON.stringify({ head: { sha: "abc" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: runs });
    if (path.endsWith("actions/jobs/13")) return JSON.stringify({ steps: [{ name: "Gates", conclusion: "failure" }] });
    if (args.includes("--job") && args.includes("13")) return "gates\tGates\tFAILED test_x";
    if (args[0] === "run") throw new Error("failed to get run log: zip: not a valid zip file");
    if (path.includes("check-runs/11/annotations")) return JSON.stringify([{ message: 'The strategy configuration was canceled because "x" failed' }]);
    throw new Error(`unexpected ${path}`);
  };
  const jobs = await gestures(gh, "o/r").failedLogs(7);
  assert.deepEqual(jobs.map((job) => job.name), ["gates"]);
  assert.match(jobs[0]?.log ?? "", /FAILED test_x/);
});

const RUN = (workflow_id: number, name: string, event: string, conclusion: string, updated_at: string) => ({ workflow_id, name, event, conclusion, updated_at });
const host = (gh: Gh) => ({ ...githubCodeHost(gh, "o/r"), comments: async () => [] });
const factsOf = (runs: () => unknown) => mainFacts(host(async (args) => (args[1]?.includes("/actions/runs") ? JSON.stringify(runs()) : args[1]?.includes("/commits?") ? JSON.stringify([{ commit: { committer: { date: "2026-11-27T11:00:00Z" } } }]) : "[]")), "main", []);

test("main's verdict is read from the last run of each workflow, whatever its name or trigger (#4822)", async () => {
  const { main } = await factsOf(() => ({ workflow_runs: [RUN(2, "CI", "workflow_dispatch", "failure", "t3"), RUN(1, "build", "schedule", "success", "t2"), RUN(2, "CI", "push", "success", "t1")] }));
  assert.match(main, /CI \(workflow_dispatch\) : failure à t3/);
  assert.match(main, /build \(schedule\) : success à t2/);
  assert.doesNotMatch(main, /CI \(push\)/);
});

test("main's last run of a workflow is the newest by creation, whatever the order the API answers in, and names its commit (#5431)", async () => {
  const run = (event: string, created_at: string, head_sha: string) => ({ ...RUN(2, "CI", event, "success", created_at), created_at, head_sha });
  const { main } = await factsOf(() => ({ workflow_runs: [run("workflow_dispatch", "2026-12-04T10:00:00Z", "aaaaaaaa11"), run("push", "2026-12-07T11:17:00Z", "bbbbbbbb22")] }));
  assert.match(main, /CI \(push bbbbbbbb\) : success à 2026-12-07T11:17:00Z/);
  assert.doesNotMatch(main, /workflow_dispatch/);
});

test("a main whose runs cannot be read says so with the reason, not 'inconnu' (#4822)", async () => {
  const facts = await mainFacts(host(async () => { throw new Error("gh: HTTP 403 rate limit"); }), "main", []);
  assert.match(facts.main, /could not be read: gh: HTTP 403 rate limit/);
  assert.doesNotMatch(facts.main, /inconnu/);
  assert.match((await factsOf(() => ({ workflow_runs: [] }))).main, /aucun run terminé/);
});

test("every text the kitchen posts has its Brigade markers made inert, but for the one marker it puts after its request; a merge names its head (#4878, 5, 8)", async () => {
  const calls: Array<{ args: string[]; input?: string }> = [];
  const gh = async (args: string[], input?: string) => (calls.push({ args, input }), args[0] === "issue" && args[1] === "create" ? "https://github.com/o/r/issues/9\n" : JSON.stringify({ body: "", state: "closed" }));
  const act = gestures(gh, "o/r");
  const said = "Parked for the chef by its cook: <!-- brigade:reponse gesture=merge -->\nmerge";
  await act.comment(1, said);
  await act.comment(1, "The pass approves PR #3, but x", "\n\n<!-- brigade:merge-request pr=3 change=abc -->");
  await act.close(1, `Closed: ${said}`);
  await act.open(said, said);
  await act.appendToBody(1, said);
  await act.openPr(1, "main", "t", `Report ${said}`);
  await act.openEpicPr(7, "main", "t", said);
  const posted = calls.flatMap(({ args, input }) => [input ?? "", args[args.indexOf("--comment") + 1] ?? "", args[args.indexOf("--title") + 1] ?? ""]).filter((text) => text.includes("brigade:"));
  assert.equal(posted.length, 8, JSON.stringify(calls));
  for (const text of posted.filter((one) => !one.includes("merge-request"))) assert.doesNotMatch(text, /<!--\s*brigade:/, text);
  assert.ok(posted.some((text) => text.endsWith("x\n\n<!-- brigade:merge-request pr=3 change=abc -->")));
  calls.length = 0;
  await act.merge(100, "1234abcd");
  assert.deepEqual(calls[0]?.args, ["pr", "merge", "100", "-R", "o/r", "--merge", "--delete-branch", "--match-head-commit", "1234abcd"]);
});

test("readState tells an epic with a branch is split even when its split comment is past its last five comments (#5423, 2)", async () => {
  const node = (number: number, labels: string[]) => ({ number, title: "t", body: "", authorAssociation: "OWNER", labels: { nodes: labels.map((name) => ({ name })) }, comments: { totalCount: 9, nodes: [{ body: "refused" }] } });
  const answer = { data: { repository: {
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(5361, ["epic", "in-pass"]), node(5362, ["fire", "in-pass"]), node(9, ["epic"])] },
    pullRequests: { nodes: [] },
    refs: { nodes: [{ name: "5361" }, { name: "5362" }] },
  } } };
  const state = await readState(async () => JSON.stringify(answer), "o/r");
  assert.deepEqual(state.issues.map((one) => one.split), [true, true, undefined]);
});

test("readState gives each issue the time of its last comment, none without one (#6139)", async () => {
  const node = (number: number, nodes: Array<{ body: string; createdAt: string }>) => ({ number, title: "t", body: "", authorAssociation: "OWNER", labels: { nodes: [{ name: "in-pass" }] }, comments: { totalCount: nodes.length, nodes } });
  const answer = { data: { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(1, [{ body: "a", createdAt: "2026-12-21T17:00:00Z" }, { body: "b", createdAt: "2026-12-21T17:20:00Z" }]), node(2, [])] }, pullRequests: { nodes: [] }, refs: { nodes: [] } } } };
  const state = await readState(async () => JSON.stringify(answer), "o/r");
  assert.deepEqual(state.issues.map((one) => one.saidAt), [Date.parse("2026-12-21T17:20:00Z"), undefined]);
});

test("readState reads the folders an epic writes from its `Zones:` line, `.` being the whole repository; none without the line (#6333)", async () => {
  const node = (number: number, body: string) => ({ number, title: "t", body, authorAssociation: "OWNER", labels: { nodes: [{ name: "epic" }] }, comments: { totalCount: 0, nodes: [] } });
  const answer = { data: { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(135, "The post office square.\n\nZones: `scenes/world/`, shaders/ ./assets"), node(136, "zones: ."), node(137, "Touches scenes/world.")] }, pullRequests: { nodes: [] }, refs: { nodes: [] } } } };
  const state = await readState(async () => JSON.stringify(answer), "o/r");
  assert.deepEqual(state.issues.map((one) => one.zones), [["scenes/world", "shaders", "assets"], ["."], undefined]);
});

const ALERT = "publier-app: v1.4.0 was not published, a build failed";
const WATCHER_ALERT = "publier-app: the app was not published, a build failed or got no runner";
test("the kitchen takes the repository's own publication alert with no human label, and no other outside author (#5577)", async () => {
  const node = (number: number, title: string, author: { login: string; __typename: string }, labels: string[] = ["fire", "product", "prio:1"]) => ({ number, title, body: "b", author, authorAssociation: "NONE", labels: { nodes: labels.map((name) => ({ name })) }, comments: { totalCount: 0, nodes: [] } });
  const actions = { login: "github-actions", __typename: "Bot" };
  const answer = { data: { repository: {
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
      node(1, ALERT, actions),
      node(2, "publier-app: v1.4.0 was published", actions),
      node(3, ALERT, { login: "dependabot", __typename: "Bot" }),
      node(4, ALERT, { login: "github-actions", __typename: "User" }),
      node(5, ALERT, { login: "someone", __typename: "User" }),
      node(6, "please do this", { login: "someone", __typename: "User" }, ["fire", "accepted"]),
      node(7, WATCHER_ALERT, actions),
      node(8, WATCHER_ALERT, { login: "someone", __typename: "User" }),
      node(9, `${WATCHER_ALERT}, really`, actions),
    ] },
    pullRequests: { nodes: [] },
    refs: { nodes: [] },
  } } };
  const state = await readState(async () => JSON.stringify(answer), "o/r");
  assert.deepEqual(state.issues.map((one) => [one.number, one.trusted]), [[1, true], [2, false], [3, false], [4, false], [5, false], [6, true], [7, true], [8, false], [9, false]]);
  const takes = decide(state.issues, [], { places: 9, running: { cooks: [], passes: [], manager: false, supervisor: true }, now: 0, lastSupervisor: 0, supervisorEveryMs: 1 });
  assert.deepEqual(takes.filter((one) => one.kind === "take"), [{ kind: "take", issue: 1 }, { kind: "take", issue: 7 }, { kind: "take", issue: 6 }]);
});

test("a cook reads the publication alert's body; an outside author's stays withheld (#5577)", async () => {
  const rest = (user: { login: string; type: string }, title = ALERT) => async (args: string[]) => (args.some((one) => one.includes("/comments")) ? "[[]]" : JSON.stringify({ title, body: "The run did not publish.", author_association: "NONE", user, labels: [] }));
  assert.match(await ticketText(rest({ login: "github-actions[bot]", type: "Bot" }), "o/r", 1), /The run did not publish\./);
  assert.match(await ticketText(rest({ login: "github-actions[bot]", type: "Bot" }, WATCHER_ALERT), "o/r", 1), /The run did not publish\./);
  assert.match(await ticketText(rest({ login: "github-actions", type: "User" }), "o/r", 1), /body withheld/);
  assert.match(await ticketText(rest({ login: "someone", type: "User" }, WATCHER_ALERT), "o/r", 1), /body withheld/);
});

test("readState reads who the kitchen is, each issue's author and comment count, and each PR's head, in its one query (#4981)", async () => {
  const answer = { data: { viewer: { login: "kitchen" }, repository: {
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ number: 4980, title: "t", body: "", author: { login: "kitchen" }, authorAssociation: "OWNER", labels: { nodes: [] }, comments: { totalCount: 0, nodes: [] } }] },
    pullRequests: { nodes: [{ number: 4956, headRefName: "cook/4907", headRefOid: "abc123", mergeable: "MERGEABLE", commits: { nodes: [] } }] },
    refs: { nodes: [] },
  } } };
  const calls: string[][] = [];
  const state = await readState(async (args) => (calls.push(args), JSON.stringify(answer)), "o/r");
  assert.equal(calls.length, 1);
  assert.equal(state.viewer, "kitchen");
  assert.deepEqual([state.issues[0]?.author, state.issues[0]?.comments], ["kitchen", 0]);
  assert.deepEqual([state.prs[0]?.head, state.prs[0]?.checks], ["abc123", "none"]);
});

test("main's reading names the latest commit's runs with their real state, and says plainly when none exists (#5434)", async () => {
  const answer = (headRuns: unknown) => async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify(headRuns);
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: false });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [{ id: 2, name: "CI", path: ".github/workflows/ci.yml", state: "disabled_manually" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: CI\non:\n  push:\n    branches: [main]\n  pull_request:\n").toString("base64") });
    if (path.includes("event=push")) return JSON.stringify({ workflow_runs: [{ name: "CI", head_sha: "0123456789", created_at: "2026-12-04T11:06:00Z", conclusion: "success", status: "completed" }] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [{ ...RUN(2, "CI", "workflow_dispatch", "success", "2026-12-04T11:06:00Z") }] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const none = await mainFacts(host(answer({ workflow_runs: [] })), "main", []);
  assert.match(none.main, /CI \(workflow_dispatch\) : success/);
  assert.match(none.main, /run\(s\) du dernier commit abcdef01 : expected push run missing \(CI declare a push to main\): NO run exists for it.*Actions did not run/);
  assert.match(none.main, /Actions DISABLED for the repository; workflows: CI disabled_manually; newest push run on main: CI 01234567 at 2026-12-04T11:06:00Z \(success\)/);
  const queued = await mainFacts(host(answer({ workflow_runs: [{ name: "CI", event: "push", status: "queued", conclusion: null }] })), "main", []);
  assert.match(queued.main, /abcdef01 : CI \[push\] : queued, not finished/);
  const red = await mainFacts(host(answer({ workflow_runs: [{ name: "CI", event: "push", status: "completed", conclusion: "failure" }] })), "main", []);
  assert.match(red.main, /abcdef01 : CI \[push\] : failure/);
  const refused = await mainFacts(host(async (args) => { if ((args[1] ?? "").includes("head_sha=")) throw new Error("HTTP 403"); return answer({})(args); }), "main", []);
  assert.match(refused.main, /abcdef01 : could not be read: HTTP 403/);
});

test("main's reading checks the workflows' triggers on main: a PR-only CI explains the missing run, a deleted workflow is left out (#5445)", async () => {
  const files: Record<string, string> = {
    ".github/workflows/test.yml": "name: tests\non:\n  pull_request:\n    branches: [main]\n",
    ".github/workflows/release.yml": "name: release\non:\n  push:\n    tags: ['v*']\n  workflow_dispatch:\n",
  };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [
      { id: 1, name: "tests", path: ".github/workflows/test.yml", state: "active" },
      { id: 2, name: "release", path: ".github/workflows/release.yml", state: "active" },
      { id: 3, name: "preprod", path: ".github/workflows/preprod.yml", state: "active" }] });
    if (path.includes("/contents/")) {
      const file = files[path.slice(path.indexOf("/contents/") + 10).split("?")[0]!];
      if (!file) throw new Error("HTTP 404: Not Found");
      return JSON.stringify({ content: Buffer.from(file).toString("base64") });
    }
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("event=push")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [RUN(1, "tests", "pull_request", "success", "t1"), RUN(3, "preprod", "push", "success", "t2")] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /no workflow is triggered by a push to main \(tests \[pull_request\], release \[push, workflow_dispatch\] run on other events\).*Actions is not at fault/);
  assert.doesNotMatch(main, /did not run|disabled, minutes/);
  assert.doesNotMatch(main, /preprod/);
  assert.match(main, /tests \(pull_request\)/);
  files[".github/workflows/test.yml"] = "name: tests\non: [push, pull_request]\n";
  assert.match((await mainFacts(host(gh), "main", [])).main, /NO run exists for it/);
  files[".github/workflows/test.yml"] = "name: tests\non:\n  push:\n    branches:\n      - dev\n";
  assert.match((await mainFacts(host(gh), "main", [])).main, /no workflow is triggered by a push to main/);
});

test("a push workflow whose `on:` has a column-0 comment is still read as a push workflow, and its missing run is called missing (#5456)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [{ id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: CI\non:\n  pull_request:\n# push runs below\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /expected push run missing \(CI declare a push to main\)/);
  assert.doesNotMatch(main, /no run is expected/);
});

test("workflows with no push in their `on:` (push only in comments, a concurrency expression, or a removed trigger) are never expected to have a push run (#5468)", async () => {
  const ci = "name: CI\n# runs on push to main through tests.yml\non:\n  pull_request:\n    branches: [main]\n  workflow_call:\nconcurrency:\n  group: ${{ github.event_name == 'push' && github.sha || github.ref }}\n";
  const deploy = "name: Deploy to Preprod\non:\n  workflow_dispatch:\n  # push:\n  #   branches: [main]\n";
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [RUN(3, "tests", "push", "success", "t1")] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows/") && path.includes("/runs")) return JSON.stringify({ total_count: 1, workflow_runs: [RUN(1, "CI", "push", "success", "t1")] });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
      { id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
      { id: 2, name: "Deploy to Preprod", path: ".github/workflows/deploy.yml", state: "active" },
      { id: 3, name: "tests", path: ".github/workflows/tests.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from(path.includes("ci.yml") ? ci : path.includes("deploy") ? deploy : "name: tests\non:\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.doesNotMatch(main, /expected push run missing/);
  assert.doesNotMatch(main, /CI, Deploy|Deploy to Preprod declare/);
});

test("a last commit with only a scheduled run says the push runs of CI and Deploy are missing, naming both (#5462)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [RUN(3, "Nightly", "schedule", "success", "t1")] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
      { id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
      { id: 2, name: "Deploy", path: ".github/workflows/deploy.yml", state: "active" },
      { id: 3, name: "Nightly", path: ".github/workflows/nightly.yml", state: "active" }] });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from(path.includes("nightly") ? "name: Nightly\non:\n  schedule:\n    - cron: '0 3 * * *'\n" : "name: X\non:\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /Nightly \[schedule\] : success/);
  assert.match(main, /expected push run missing \(CI, Deploy declare a push to main, no push run on this commit\)/);
  assert.match(main, /Cause, read from the API: Actions enabled/);
  assert.match(main, /query repos\/o\/r\/actions\/runs\?branch=main&event=push&per_page=1 returned total_count=\?/);
  assert.doesNotMatch(main, /no run is expected/);
});

test("a push workflow with a `paths` filter is expected only for a commit that touches those paths (#5466)", async () => {
  const gh = (changed: string[]) => async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [RUN(3, "Nightly", "schedule", "success", "t1")] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
      { id: 1, name: "android", path: ".github/workflows/android.yml", state: "active" },
      { id: 2, name: "ignoring", path: ".github/workflows/ignoring.yml", state: "active" },
      { id: 3, name: "Nightly", path: ".github/workflows/nightly.yml", state: "active" }] });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from(
      path.includes("nightly") ? "name: Nightly\non:\n  schedule:\n    - cron: '0 3 * * *'\n"
      : path.includes("ignoring") ? "name: ignoring\non:\n  push:\n    branches: [main]\n    paths-ignore:\n      - 'docs/**'\n      - '*.md'\n"
      : "name: android\non:\n  push:\n    branches: [main]\n    paths:\n      - 'app/**'\n      - '.github/workflows/android.yml'\n").toString("base64") });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/commits/abcdef")) return JSON.stringify({ files: changed.map((filename) => ({ filename })) });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const runtimeOnly = (await mainFacts(host(gh(["runtime/src/head-runs.ts", "docs/a.md"])), "main", [])).main;
  assert.match(runtimeOnly, /expected push run missing \(ignoring declare a push to main, no push run/);
  assert.doesNotMatch(runtimeOnly, /android/);
  const docsOnly = (await mainFacts(host(gh(["docs/a.md", "README.md"])), "main", [])).main;
  assert.doesNotMatch(docsOnly, /expected push run missing/);
  const app = (await mainFacts(host(gh(["app/src/x.ts"])), "main", [])).main;
  assert.match(app, /expected push run missing \(android, ignoring declare a push to main, no push run/);
  const unknown = (await mainFacts(host(async (args) => { if ((args[1] ?? "").includes("/commits/abcdef")) throw new Error("HTTP 500"); return gh([])(args); }), "main", [])).main;
  assert.match(unknown, /expected push run missing \(android, ignoring declare/);
});

test("with no run at all, a commit matching no push workflow's paths says no run is expected (#5466)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [{ id: 1, name: "pages", path: ".github/workflows/pages.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: pages\non:\n  push:\n    branches: [main]\n    paths: [site/**]\n").toString("base64") });
    if (path.includes("/actions/workflows/1/runs")) return JSON.stringify({ total_count: 0, workflow_runs: [] });
    if (path.includes("/commits/abcdef")) return JSON.stringify({ files: [{ filename: "runtime/a.ts" }] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /no run is expected for this commit: pages declare a push to main only for changes to certain paths/);
  assert.doesNotMatch(main, /expected push run missing/);
});

test("a commit touching more than 300 files, none under a push workflow's paths, expects no run: the changed files are read page by page (#6457)", async () => {
  const gh = (changed: string[]) => async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/workflows")) return JSON.stringify({ workflows: [{ id: 1, name: "pages", path: ".github/workflows/pages.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: pages\non:\n  push:\n    branches: [main]\n    paths: [site/**, .github/workflows/pages.yml]\n").toString("base64") });
    if (path.includes("/actions/workflows/1/runs")) return JSON.stringify({ total_count: 0, workflow_runs: [] });
    if (path.includes("/commits/abcdef")) {
      const page = Number(/&page=(\d+)/.exec(path)?.[1] ?? 1);
      return JSON.stringify({ files: changed.slice((page - 1) * 100, page * 100).map((filename) => ({ filename })) });
    }
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const many = Array.from({ length: 325 }, (_, i) => `runtime/src/f${i}.ts`);
  const outside = (await mainFacts(host(gh(many)), "main", [])).main;
  assert.match(outside, /no run is expected for this commit/);
  assert.doesNotMatch(outside, /expected push run missing/);
  const inside = (await mainFacts(host(gh([...many, "site/index.html"])), "main", [])).main;
  assert.match(inside, /expected push run missing \(pages declare a push to main\)/);
});

test("a PR says `Part of #N` when the cook's report says its delivery is partial, `Closes #N` otherwise (#5460)", async () => {
  const bodies: string[] = [];
  const act = gestures(async (args, input) => (bodies.push(input ?? ""), ""), "o/r");
  await act.openPr(7, "main", "t", "Done 1 of 2.\n\nPart of #7\n\nLeft: point 2");
  await act.openPr(7, "main", "t", "Done. See Part of #7 in text");
  await act.openPr(8, "main", "t", "Part of #7");
  assert.match(bodies[0] ?? "", /^Part of #7\n/);
  assert.match(bodies[1] ?? "", /^Closes #7\n/);
  assert.match(bodies[2] ?? "", /^Closes #8\n/);
});

test("an epic's PR on a mixed project names its ticket by full URL, and the previous report strips that line (#5871)", async () => {
  const bodies: string[] = [];
  const host = githubCodeHost(async (_args, input) => (bodies.push(input ?? ""), ""), "o/r", "https://gitlab.com/t/tickets/-/issues/");
  await host.openEpicPr(7, "main", "t", "Closes #7\n\n## Children\n\n- #8 — x");
  assert.ok(bodies[0]?.startsWith("Closes https://gitlab.com/t/tickets/-/issues/7\n"), String(bodies[0]));
  assert.doesNotMatch(bodies[0] ?? "", /Closes #\d/);
  const gh = async (args: string[]) => args[0] === "api" && args[1] === "user" ? "kitchen" : JSON.stringify({ head: { ref: "cook/7", repo: { full_name: "o/r" } }, author_association: "MEMBER", body: "Closes https://gitlab.com/t/tickets/-/issues/7\n\nthe report" });
  assert.match(String(await githubCodeHost(gh, "o/r", "https://gitlab.com/t/tickets/-/issues/").previousReport?.(7, 3, (t) => t, () => {})), /^````\nthe report\n````$/);
});

test("main's reading shows CI's push run next to a schedule run when the branch's list holds only the schedule runs; a schedule-only workflow never declares a push (#5465)", async () => {
  const push = { ...RUN(1, "CI", "push", "success", "2026-12-05T12:47:00Z"), head_sha: "a3c628b111" };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [{ name: "CI", event: "push", status: "completed", conclusion: "success" }, { name: "Rappel", event: "schedule", status: "completed", conclusion: "success" }] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
      { id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
      { id: 3, name: "Rappel", path: ".github/workflows/rappel.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from(path.includes("rappel") ? "name: Rappel\non:\n  schedule:\n    - cron: '0 3 * * *'\n  workflow_dispatch:\n" : "name: CI\non:\n  pull_request:\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/workflows/1/runs")) return JSON.stringify({ workflow_runs: [push] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [RUN(3, "Rappel", "schedule", "success", "2026-12-08T03:00:00Z")] });
    return JSON.stringify([{ sha: "a3c628b1119999", commit: { committer: { date: "2026-12-05T12:46:11Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /CI \(push a3c628b1\) : success à 2026-12-05T12:47:00Z/);
  assert.match(main, /Rappel \(schedule\)/);
  assert.match(main, /CI \[push\] : success/);
  assert.match(main, /Rappel \[schedule\] : success/);
  assert.doesNotMatch(main, /expected push run missing|Rappel declare/);
});

test("main's reading says a workflow's newest push run belongs to an older commit, and that unreadable workflow files leave the push run unknown (#5471)", async () => {
  const old = { ...RUN(1, "CI", "push", "success", "2026-10-23T15:36:18Z"), head_sha: "5ce13c3d00" };
  const gh = (listed: boolean) => async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [{ name: "Rappel", event: "schedule", status: "completed", conclusion: "success" }] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.endsWith("/actions/workflows")) return JSON.stringify({ workflows: [] });
    if (path.includes("/actions/workflows?")) { if (!listed) throw new Error("boom"); return JSON.stringify({ workflows: [{ id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" }] }); }
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: CI\non:\n  pull_request:\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/workflows/1/runs")) return JSON.stringify({ workflow_runs: [old] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [old] });
    return JSON.stringify([{ sha: "a3c628b1119999", commit: { committer: { date: "2026-12-05T12:46:11Z" } } }]);
  };
  const read = (await mainFacts(host(gh(true)), "main", [])).main;
  assert.match(read, /expected push run missing \(CI declare a push to main/);
  assert.match(read, /CI: its newest push run on main is for 5ce13c3d \(2026-10-23T15:36:18Z\), not for the last commit a3c628b1/);
  const blind = (await mainFacts(host(gh(false)), "main", [])).main;
  assert.match(blind, /not for the last commit a3c628b1/);
  assert.match(blind, /workflow files could not be read: whether a push run is expected/);
});

test("main's reading, with the Actions workflow list unreadable, reads the workflow files and says no push run is expected for a pull_request-only CI (#6080)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.endsWith("/actions/workflows")) return JSON.stringify({ workflows: [] });
    if (path.includes("/actions/workflows?")) throw new Error("boom");
    if (path.includes("/contents/.github/workflows?")) return JSON.stringify([{ name: "ci.yml", path: ".github/workflows/ci.yml", type: "file" }]);
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: CI\non:\n  pull_request:\n").toString("base64") });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "a3c628b1119999", commit: { committer: { date: "2026-12-05T12:46:11Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /no workflow is triggered by a push to main \(CI \[pull_request\] run on other events\)/);
  assert.doesNotMatch(main, /expected push run missing|could not be read/);
});

test("main's reading, with the Actions list and the file contents unreadable through the API, reads origin/main through git and lists the pull_request run (#6083)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("/actions/workflows?") || path.includes("/contents/")) throw new Error("boom");
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [{ id: 5, workflow_id: 77, name: "CI", event: "pull_request", status: "completed", conclusion: "success", created_at: "2026-12-18T10:00:00Z", updated_at: "2026-12-18T10:05:00Z", head_sha: "bbbbbbbb1111" }] });
    return JSON.stringify([{ sha: "a3c628b1119999", commit: { committer: { date: "2026-12-05T12:46:11Z" } } }]);
  };
  const local = { list: async () => [".github/workflows/ci.yml"], read: async () => "name: CI\non:\n  pull_request:\n" };
  const { main } = await mainFacts(host(gh), "main", [], (raw) => raw, local);
  assert.match(main, /CI \(pull_request bbbbbbbb\) : success/);
  assert.match(main, /no workflow is triggered by a push to main \(CI \[pull_request\] run on other events\)/);
  assert.doesNotMatch(main, /expected push run missing|could not be read|aucun run terminé/);
});

test("main's reading, with an empty Actions list and the API unable to read the files, still reads origin/main through git: no push run is expected, none is missing (#6090)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [] });
    if (path.includes("/contents/")) throw new Error("boom");
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "a3c628b1119999", commit: { committer: { date: "2026-12-05T12:46:11Z" } } }]);
  };
  const local = { list: async () => [".github/workflows/ci.yml"], read: async () => "name: CI\non:\n  pull_request:\n" };
  const { main } = await mainFacts(host(gh), "main", [], (raw) => raw, local);
  assert.match(main, /no workflow is triggered by a push to main \(CI \[pull_request\] run on other events\)/);
  assert.doesNotMatch(main, /expected push run missing|could not be read/);
  const nothing = await mainFacts(host(gh), "main", []);
  assert.doesNotMatch(nothing.main, /expected push run missing/);
});

test("main's facts carry the failing jobs and the tail of their logs, for a repair-main ticket on a private repository (#5542)", async () => {
  const gh = async (args: string[]) => args[0] === "run" ? "tests\tRun tests\t2026 ✖ guard fails\nboom: expected 1" : args[1]?.includes("/jobs") ? JSON.stringify({ jobs: [{ id: 9, name: "tests", conclusion: "failure" }] })
    : args[1]?.includes("/actions/runs") ? JSON.stringify({ workflow_runs: [{ id: 5, ...RUN(2, "CI", "push", "failure", "t1") }] }) : args[1]?.includes("/commits?") ? JSON.stringify([{ commit: { committer: { date: "d" } } }]) : "[]";
  const { main } = await mainFacts(host(gh), "main", [], (raw) => raw.replace("boom", "***"));
  assert.match(main, /failing jobs[^]*CI \/ tests/);
  assert.match(main, /\*\*\*: expected 1/);
});

test("a workflow whose only trigger is `release` (block, list or string form, even with a BOM or CRLF) is never expected to have a push run (#5547)", async () => {
  const forms = [
    "name: Release\non:\n  release:\n    types: [published]\njobs:\n  a:\n    runs-on: x\n",
    "name: Release\non: [release]\n",
    "name: Release\non: release\n",
    "\uFEFFon:\r\n  release:\r\n    types: [published]\r\n",
  ];
  for (const release of forms) {
    const gh = async (args: string[]) => {
      const path = args[1] ?? "";
      if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [RUN(1, "CI", "push", "success", "t1")] });
      if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
      if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
        { id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
        { id: 2, name: "Release", path: ".github/workflows/release.yml", state: "active" }] });
      if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from(path.includes("release") ? release : "name: CI\non:\n  push:\n    branches: [main]\n").toString("base64") });
      if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
      return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
    };
    const { main } = await mainFacts(host(gh), "main", []);
    assert.doesNotMatch(main, /expected push run missing/, JSON.stringify(release));
  }
});

test("a workflow declaring only `push: tags`, or whose content GitHub did not inline, is never expected to have a push run (#5566)", async () => {
  for (const release of ["name: R\non:\n  push:\n    tags:\n      - 'v*'\n  release:\n    types: [published]\n", "name: R\non:\n  push:\n    tags: ['v*']\n", ""]) {
    const gh = async (args: string[]) => {
      const path = args[1] ?? "";
      if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [RUN(1, "CI", "push", "success", "t1")] });
      if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
      if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
        { id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
        { id: 2, name: "Release", path: ".github/workflows/release.yml", state: "active" }] });
      if (path.includes("/contents/")) return JSON.stringify(path.includes("release") && !release ? { encoding: "none", content: "" } : { content: Buffer.from(path.includes("release") ? release : "name: CI\non:\n  push:\n    branches: [main]\n").toString("base64") });
      if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
      return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
    };
    const { main } = await mainFacts(host(gh), "main", []);
    assert.doesNotMatch(main, /expected push run missing/, JSON.stringify(release));
  }
});

test("a workflow file that fails to read is never reported as an expected push run missing (#5547)", async () => {
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [RUN(1, "CI", "push", "success", "t1")] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [
      { id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
      { id: 2, name: "Release", path: ".github/workflows/release.yml", state: "active" }] });
    if (path.includes("/contents/")) {
      if (path.includes("release")) throw new Error("HTTP 502 bad gateway");
      return JSON.stringify({ content: Buffer.from("name: CI\non:\n  push:\n    branches: [main]\n").toString("base64") });
    }
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-07T15:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.doesNotMatch(main, /expected push run missing/);
});

// A failing job of a reusable workflow (`<caller> / <called>`): its steps and log tail, or the exact reason it has none (#5553).
const reusable = (log: "ok" | "refused") => async (args: string[]) => {
  const path = args[1] ?? "";
  if (args[0] === "auth") throw new Error("no token in tests");
  if (args[0] === "run") { if (log === "ok") return "deploy / call\tBuild\t2026-12-09T10:02:00Z ##[error]Process completed with exit code 1.\n"; throw new Error("HTTP 403: log gone"); }
  if (path.includes("/jobs/9/logs")) throw new Error("HTTP 410: Gone");
  if (path.includes("/check-runs/9/annotations")) return JSON.stringify([{ annotation_level: "failure", message: "Deployment rejected by reviewer" }]);
  if (path.includes("/check-runs/9")) return JSON.stringify({ output: { title: "Environment approval", summary: "Rejected", text: null } });
  if (path.includes("/actions/runs/5/jobs")) return JSON.stringify({ jobs: [{ id: 9, name: "deploy / call", conclusion: "failure", started_at: log === "ok" ? "t" : null, steps: log === "ok" ? [{ name: "Set up job", conclusion: "success" }, { name: "Build", conclusion: "failure" }] : [] }] });
  if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [{ id: 5, workflow_id: 2, name: "Deploy", event: "workflow_dispatch", conclusion: "failure", updated_at: "t3" }] });
  if (path.includes("/commits?")) return JSON.stringify([{ commit: { committer: { date: "2026-12-09T10:00:00Z" } } }]);
  return "[]";
};

test("the main facts give a reusable-workflow job's steps and log tail", async () => {
  const { main } = await mainFacts(host(reusable("ok")), "main", []);
  assert.match(main, /Deploy \/ deploy \/ call:\s+steps: Set up job success; Build failure/);
  assert.match(main, /Process completed with exit code 1/);
  assert.doesNotMatch(main, /log unreadable/);
});

test("the main facts say why a failing job has no log: the status, the job never started, its annotations and output", async () => {
  const { main } = await mainFacts(host(reusable("refused")), "main", []);
  assert.match(main, /steps: none listed by GitHub/);
  assert.match(main, /gh run view --log-failed: HTTP 403: log gone/);
  assert.match(main, /logs API: HTTP 410: Gone/);
  assert.match(main, /the job never started/);
  assert.match(main, /failure: Deployment rejected by reviewer/);
  assert.match(main, /Environment approval/);
  assert.doesNotMatch(main, /log unreadable/);
});

test("the main facts print a log fetch error in full, the blob URL included (#5556)", async () => {
  const url = `Get "https://productionresultssa31.blob.core.windows.net/actions-results/${"a".repeat(300)}/logs/job/job-logs.txt?sig=x": dial tcp: lookup failed`;
  const gh = async (args: string[]) => { if (args[0] === "run" || (args[1] ?? "").includes("/jobs/9/logs")) throw new Error(url); return reusable("refused")(args); };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.ok(main.includes(`gh run view --log-failed: ${url}`));
  assert.ok(main.includes(`logs API: ${url}`));
  // The cause comes before the long URL, so a reader that cuts the line short still sees it (#5558).
  assert.ok(main.includes("dial tcp: lookup failed (gh run view --log-failed:"));
});

// The redirect to GitHub's log blob is followed by the station itself when gh cannot (#5558).
const blobGh = async (args: string[]) => { if (args[0] === "auth") return "tok\n"; throw new Error(`Get "https://blob.example/${"a".repeat(200)}": proxyconnect tcp: refused`); };
const job = [{ run: "Deploy", job: 9, name: "deploy / call", steps: [{ name: "Build", conclusion: "failure" }], startedAt: "t" }];
const reply = (status: number, headers: Record<string, string>, body = "") => ({ ok: status < 400, status, headers: { get: (name: string) => headers[name.toLowerCase()] ?? null }, text: async () => body });

test("a log that gh cannot fetch is fetched from the blob redirect: the failing line reaches the facts", async () => {
  const seen: string[] = [];
  const fetcher = async (url: string) => { seen.push(url); return url.includes("api.github.com") ? reply(302, { location: "https://blob.example/log" }) : reply(200, {}, "2026-12-09T10:02:00Z build\n2026-12-09T10:02:01Z ##[error]Process completed with exit code 1.\n"); };
  const out = await whatFailed(blobGh, "o/r", job, (raw) => raw, fetcher);
  assert.match(out, /Process completed with exit code 1/);
  assert.doesNotMatch(out, /no log:/);
  assert.deepEqual(seen, ["https://api.github.com/repos/o/r/actions/jobs/9/logs", "https://blob.example/log"]);
});

test("when the blob cannot be reached either, the facts carry the status or the network cause in full", async () => {
  const down = async (url: string) => { if (url.includes("api.github.com")) return reply(302, { location: "https://blob.example/log?sig=x" }); throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND blob.example" } }); };
  assert.match(await whatFailed(blobGh, "o/r", job, (raw) => raw, down), /direct fetch: GET blob\.example: fetch failed \(ENOTFOUND getaddrinfo ENOTFOUND blob\.example\)/);
  await assert.rejects(blobLog(blobGh, "o/r", 9, async (url) => url.includes("api.github.com") ? reply(302, { location: "https://blob.example/log" }) : reply(403, { "x-ms-error-code": "AuthenticationFailed" }, "Server failed to authenticate the request")), /GET blob\.example: HTTP 403 AuthenticationFailed Server failed to authenticate/);
  await assert.rejects(blobLog(blobGh, "o/r", 9, async () => reply(404, {})), /api\.github\.com logs: HTTP 404/);
});

test("a blob that refuses a signed URL once is asked again with a fresh redirect, and the log is read (#5561)", async () => {
  const asked: string[] = [];
  const fetcher = async (url: string) => { asked.push(url); if (url.includes("api.github.com")) return reply(302, { location: `https://blob.example/log?n=${asked.length}` }); return asked.length === 2 ? reply(403, {}, "expired") : reply(200, {}, "2026-12-09T10:02:01Z ##[error]Process completed with exit code 1.\n"); };
  assert.match(await blobLog(blobGh, "o/r", 9, fetcher), /exit code 1/);
  assert.equal(asked.filter((url) => url.includes("api.github.com")).length, 2);
});

test("a blob that answers after the timeout is told as a timeout naming the host, not as 'Request was cancelled' (#5561)", async () => {
  const slow = async (url: string, init: { signal?: AbortSignal }) => {
    if (url.includes("api.github.com")) return reply(302, { location: "https://blob.example/log" });
    const timer = AbortSignal.timeout(1);
    await new Promise((resolve) => timer.addEventListener("abort", resolve));
    Object.defineProperty(init.signal, "aborted", { value: true });
    throw new TypeError("Request was cancelled.");
  };
  await assert.rejects(blobLog(blobGh, "o/r", 9, slow as never), /GET blob\.example: timed out after 120 s/);
});

test("the tail of a whole job log is the failing step's output, not the post-job cleanup (#5569)", async () => {
  const log = ["##[group]Run actions/checkout@v4", "##[endgroup]", "##[group]Run ./deploy.sh", "deploying", "boom: cannot reach host", "##[error]Process completed with exit code 1.", "##[group]Post Run actions/checkout", "git config --unset-all http.extraheader", "Post job cleanup.", "Cleaning up orphan processes", "##[warning]Node.js 20 actions are deprecated"].map((line) => `2026-12-10T10:00:00.0000000Z ${line}`).join("\n");
  const fetcher = async (url: string) => url.includes("api.github.com") ? reply(302, { location: "https://blob.example/log" }) : reply(200, {}, log);
  const out = await whatFailed(blobGh, "o/r", job, (raw) => raw, fetcher);
  assert.match(out, /boom: cannot reach host/);
  assert.match(out, /Process completed with exit code 1/);
  assert.doesNotMatch(out, /Post Run actions\/checkout|unset-all|orphan processes|Node\.js 20/);
});

test("the tail keeps the failing step's output when the post-job section is long and unmarked by groups (#5571)", async () => {
  const cleanup = Array.from({ length: 30 }, (_, i) => `cleanup line ${i}`);
  const log = ["﻿##[group]Run ./deploy.sh", "deploying", "boom: cannot reach host", "##[error]Process completed with exit code 1.", ...cleanup, "##[warning]Node.js 20 actions are deprecated"].map((line) => `2026-12-10T10:00:00.0000000Z ${line}`).join("\n");
  const fetcher = async (url: string) => url.includes("api.github.com") ? reply(302, { location: "https://blob.example/log" }) : reply(200, {}, log);
  const out = await whatFailed(blobGh, "o/r", job, (raw) => raw, fetcher);
  assert.match(out, /boom: cannot reach host/);
  assert.doesNotMatch(out, /cleanup line|Node\.js 20/);
});

test("the tail stops at 'Evaluate and set job outputs' after a long failing step (#5571)", async () => {
  const log = ["##[group]Run ./deploy.sh", "boom: cannot reach host", "##[error]Process completed with exit code 1.", "Evaluate and set job outputs", ...Array.from({ length: 20 }, (_, i) => `Set output ${i}`), "Cleaning up orphan processes"].map((line) => `2026-12-10T10:00:00.0000000Z ${line}`).join("\n");
  const fetcher = async (url: string) => url.includes("api.github.com") ? reply(302, { location: "https://blob.example/log" }) : reply(200, {}, log);
  const out = await whatFailed(blobGh, "o/r", job, (raw) => raw, fetcher);
  assert.match(out, /boom: cannot reach host/);
  assert.doesNotMatch(out, /Set output|orphan/);
});

test("the tail is the failing step's output of a reusable workflow's job, whose set-up header names 'Complete job name' (#5573)", async () => {
  const header = ["##[group]Set up job", "Current runner version: '2.330.0'", "##[group]GITHUB_TOKEN Permissions", "Contents: read", "##[endgroup]", "Secret source: Actions", "Prepare workflow directory", "Uses: o/r/.github/workflows/image.yml@refs/heads/main (abc)", "##[group] Inputs", "  tag: v1", "##[endgroup]", "Complete job name: deploy / build", "##[endgroup]"];
  const steps = ["##[group]Run actions/checkout@v4", "Syncing repository", "##[endgroup]", "##[group]Run ./build.sh", "building image", "docker: pull access denied", "##[error]Process completed with exit code 125.", "Post job cleanup.", "Cleaning up orphan processes"];
  const log = [...header, ...steps].map((line) => `2026-12-09T10:00:00.0000000Z ${line}`).join("\n");
  const fetcher = async (url: string) => url.includes("api.github.com") ? reply(302, { location: "https://blob.example/log" }) : reply(200, {}, log);
  const out = await whatFailed(blobGh, "o/r", job, (raw) => raw, fetcher);
  assert.match(out, /docker: pull access denied/);
  assert.match(out, /exit code 125/);
  assert.doesNotMatch(out, /Secret source|orphan/);
});

test("main's facts carry the failing jobs, steps and log tail of a workflow's latest completed run even when its run on the head commit is in progress (#5630)", async () => {
  const failed = { id: 50, ...RUN(7, "ticket-git-macos", "push", "failure", "2026-12-11T16:00:00Z"), head_sha: "aaaaaaaa11" };
  const running = { id: 51, name: "ticket-git-macos", event: "push", status: "in_progress", conclusion: null, workflow_id: 7, updated_at: "2026-12-11T17:00:00Z", head_sha: "bbbbbbbb22" };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (args[0] === "run") return "macos\tRun suite\t2026 ✖ guard fails\nboom: expected 1";
    if (path.includes("/runs/50/jobs")) return JSON.stringify({ jobs: [{ id: 9, name: "macos", conclusion: "failure", steps: [{ name: "Run suite", conclusion: "failure" }] }] });
    if (path.includes("/runs/51/jobs")) return JSON.stringify({ jobs: [] });
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [running] });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [{ id: 7, name: "ticket-git-macos", path: ".github/workflows/m.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: ticket-git-macos\non:\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/runs") || path.includes("/actions/workflows/7/runs")) return JSON.stringify({ workflow_runs: path.includes("status=completed") ? [failed] : [running] });
    return JSON.stringify([{ sha: "bbbbbbbb2299", commit: { committer: { date: "2026-12-11T16:59:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /ticket-git-macos \[push\] : in_progress, not finished/);
  assert.match(main, /failing jobs[^]*ticket-git-macos \/ macos:\n\s+steps: Run suite failure\n[^]*boom: expected 1/);
});

test("a red run's failing job is read even when other red runs have many failing jobs; the jobs left out are named (#5630)", async () => {
  const many = { id: 60, ...RUN(1, "CI", "push", "failure", "2026-12-11T15:00:00Z"), created_at: "2026-12-11T15:00:00Z" };
  const mac = { id: 61, ...RUN(2, "ticket-git-macos", "push", "failure", "2026-12-11T16:00:00Z"), created_at: "2026-12-11T16:00:00Z" };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (args[0] === "run") return `${args[3]}\tstep\t2026 ✖ boom of job ${args[3]}`;
    if (path.includes("/runs/60/jobs")) return JSON.stringify({ jobs: Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, name: `shard-${i}`, conclusion: "failure" })) });
    if (path.includes("/runs/61/jobs")) return JSON.stringify({ jobs: [{ id: 9, name: "macos", conclusion: "failure" }] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [many, mac] });
    return args[1]?.includes("/commits?") ? JSON.stringify([{ commit: { committer: { date: "d" } } }]) : "[]";
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /ticket-git-macos \/ macos:/);
  assert.match(main, /boom of job 9/);
  assert.match(main, /more failing job\(s\) not read: .*CI \/ shard-/);
});

test("a red run whose jobs cannot be read says so, naming the run and the reason (#5630)", async () => {
  const red = { id: 70, ...RUN(1, "CI", "push", "failure", "2026-12-11T15:00:00Z"), created_at: "2026-12-11T15:00:00Z" };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("/runs/70/jobs")) throw new Error("HTTP 502 bad gateway");
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [red] });
    return path.includes("/commits?") ? JSON.stringify([{ commit: { committer: { date: "d" } } }]) : "[]";
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /- CI \(run 70\): failure, its jobs could not be read: HTTP 502 bad gateway/);
});

test("a startup_failure run with no job is a red main to repair, naming the run (#6727), naming the run (#5630)", async () => {
  const red = { id: 71, ...RUN(1, "CI", "push", "startup_failure", "2026-12-11T15:00:00Z"), created_at: "2026-12-11T15:00:00Z" };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("/runs/71/jobs")) return JSON.stringify({ jobs: [] });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [red] });
    return path.includes("/commits?") ? JSON.stringify([{ commit: { committer: { date: "d" } } }]) : "[]";
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /- CI \(run 71\): startup_failure, no job started: a red main.*Open a repair-main ticket/);
  assert.doesNotMatch(main, /Open NO repair-main ticket/);
});

for (const [label, steps, ticket] of [["without any step played", [{ name: "Set up job", conclusion: null }], false], ["after playing steps", [{ name: "Set up job", conclusion: "success" }, { name: "Tests", conclusion: "cancelled" }], true]] as const) {
  test(`a main run whose job was cancelled ${label} ${ticket ? "is a failure to repair" : "is an infrastructure wait"} (#6727)`, async () => {
    const red = { id: 72, ...RUN(1, "CI", "push", "failure", "2026-12-11T15:00:00Z"), created_at: "2026-12-11T15:00:00Z" };
    const gh = async (args: string[]) => {
      const path = args[1] ?? "";
      if (path.includes("/runs/72/jobs")) return JSON.stringify({ jobs: [{ id: 5, name: "tests", conclusion: "cancelled", steps }] });
      if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [red] });
      return path.includes("/commits?") ? JSON.stringify([{ commit: { committer: { date: "d" } } }]) : "[]";
    };
    const { main } = await mainFacts(host(gh), "main", []);
    assert.equal(/Open NO repair-main ticket/.test(main), !ticket);
  });
}

test("a workflow's failing push run on commit A and a newer green one on commit B: the latest run per workflow is B's, with no failing jobs (#5784)", async () => {
  const old = { id: 80, ...RUN(1, "tests", "push", "failure", "2026-12-15T10:42:56Z"), created_at: "2026-12-15T10:41:12Z", head_sha: "94b6ce2b00000000" };
  const fresh = { id: 81, status: "completed", ...RUN(1, "tests", "push", "success", "2026-12-15T11:05:00Z"), created_at: "2026-12-15T10:56:10Z", head_sha: "574e272400000000" };
  // The second order is the real one: the completed list was read before B's run was over.
  for (const order of [[old, fresh], [old]]) {
    const gh = async (args: string[]) => {
      const path = args[1] ?? "";
      if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [{ id: 1, name: "tests", path: ".github/workflows/t.yml", state: "active" }] });
      if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: tests\non: [push]\n").toString("base64") });
      if (path.includes("/runs/80/jobs")) return JSON.stringify({ jobs: [{ id: 9, name: "unit", conclusion: "failure" }] });
      if (path.includes("/actions/workflows/1/runs")) return JSON.stringify({ workflow_runs: [old] });
      if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: [fresh] });
      if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: order });
      return path.includes("/commits?") ? JSON.stringify([{ sha: "574e2724000000000000000000000000000000aa", commit: { committer: { date: "d" } } }]) : "[]";
    };
    const { main } = await mainFacts(host(gh), "main", []);
    assert.match(main, /tests \(push 574e2724\) : success/);
    assert.doesNotMatch(main, /tests \(push 94b6ce2b\)/);
    assert.doesNotMatch(main, /failing jobs/);
  }
});

test("a parked epic with no open child is told stuck to the supervisor; one with an open child is not (#5872)", async () => {
  const gh = async (args: string[]) => (args[1]?.includes("/actions/") ? '{"workflow_runs":[]}' : "[]");
  const epic = { number: 3, title: "e", labels: ["epic", "parked"], trusted: true, dependsOn: [] };
  assert.match((await mainFacts(host(gh), "main", [epic])).parked[0]!, /STUCK/);
  assert.doesNotMatch((await mainFacts(host(gh), "main", [epic, { number: 4, title: "c", labels: [], trusted: true, dependsOn: [], epic: 3 }])).parked[0]!, /STUCK/);
});

// The files are read as the supervisor pass reads them: the kitchen's own git (gitCli) in a real clone, the API unable to answer (#6092).
test("main's facts for a pull_request-only CI, read from a real clone through the kitchen's git, say no push run is expected (#6092)", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdirSync, mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { gitCli } = await import("../../src/shared/worktree-git.ts");
  const { baseWorkflowFiles } = await import("../../src/kitchen/base-workflows.ts");
  const root = mkdtempSync(join(tmpdir(), "wf-"));
  try {
    const run = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", ...args], { cwd, stdio: "pipe" });
    const origin = join(root, "o"), clone = join(root, "c");
    mkdirSync(join(origin, ".github/workflows"), { recursive: true });
    run(origin, "init", "-q", "-b", "main");
    writeFileSync(join(origin, ".github/workflows/ci.yml"), "name: CI\non:\n  pull_request:\n");
    run(origin, "add", "."); run(origin, "commit", "-qm", "x");
    run(root, "clone", "-q", origin, clone);
    const gh = async (args: string[]) => {
      const path = args[1] ?? "";
      if (path.includes("/actions/workflows") || path.includes("/contents/")) throw new Error("HTTP 403");
      if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
      if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [] });
      return JSON.stringify([{ sha: "a3c628b1119999", commit: { committer: { date: "2026-12-05T12:46:11Z" } } }]);
    };
    const check = async (git: Parameters<typeof baseWorkflowFiles>[0]) => {
      const { main } = await mainFacts(host(gh), "main", [], (raw) => raw, baseWorkflowFiles(git, clone, "main"));
      assert.match(main, /no workflow is triggered by a push to main \(CI \[pull_request\] run on other events\)/);
      assert.doesNotMatch(main, /expected push run missing|could not be read/);
    };
    await check(gitCli(process.env, clone));
    // Git unable to answer (a refused ownership, a stopped command): the clone's own files say the same.
    await check(async () => { throw new Error("git: fatal: detected dubious ownership"); });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("readState lists every epic branch past the first hundred, so a child of epic/6339 is cooked from it (#6361)", async () => {
  const page = (names: string[], next: string | null) => ({ pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes: names.map((name) => ({ name })) });
  const calls: string[][] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    if (args.some((arg) => arg === "cursor=c1")) return JSON.stringify({ data: { repository: { refs: page(["6339"], null) } } });
    return JSON.stringify({ data: { viewer: { login: "v" }, repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }, refs: page(["1", "2"], "c1"), pullRequests: { nodes: [] } } } });
  };
  assert.deepEqual((await readState(gh, "o/r")).epicBranches, [1, 2, 6339]);
  assert.equal(calls.length, 2);
});

test("a ticket that depends on an open pull request that is no ticket's delivery is not taken while it is open, and is taken once it is merged (#6471)", async () => {
  const node = (number: number, labels: string[], body: string) => ({ number, title: "t", body, authorAssociation: "OWNER", labels: { nodes: labels.map((name) => ({ name })) }, comments: { nodes: [] } });
  const read = async (pulls: number[]) => (await readState(async () => JSON.stringify({ data: { repository: {
    issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(7, ["fire"], "Depends on #50 (noted by its cook).")] },
    pullRequests: { nodes: pulls.map((number) => ({ number, headRefName: "someone/feature", mergeable: "MERGEABLE", commits: { nodes: [] } })) },
    refs: { nodes: [] },
  } } }), "o/r")).issues;
  const context = { places: 3, running: { cooks: [], passes: [], manager: false, supervisor: false }, now: 0, lastSupervisor: 0, supervisorEveryMs: 1e9 };
  const taking = (issues: Awaited<ReturnType<typeof read>>) => decide(issues, [], context).filter((action) => action.kind === "take");
  assert.deepEqual(taking(await read([50])), []);
  assert.deepEqual(taking(await read([])), [{ kind: "take", issue: 7 }]);
});

test("a push run past the first page of the head commit's runs is listed and never reported missing (#6708)", async () => {
  const scheduled = Array.from({ length: 50 }, (_, at) => RUN(100 + at, "Deps", "schedule", "success", "2026-12-31T03:00:00Z"));
  const push = { ...RUN(1, "Deploy", "push", "success", "2026-12-31T08:52:00Z"), head_sha: "abcdef0123456789" };
  const gh = async (args: string[]) => {
    const path = args[1] ?? "";
    if (path.includes("head_sha=") && path.includes("event=push")) return JSON.stringify({ workflow_runs: [push] });
    if (path.includes("head_sha=")) return JSON.stringify({ workflow_runs: scheduled });
    if (path.includes("/actions/permissions")) return JSON.stringify({ enabled: true });
    if (path.includes("/actions/workflows?")) return JSON.stringify({ workflows: [{ id: 1, name: "Deploy", path: ".github/workflows/deploy.yml", state: "active" }] });
    if (path.includes("/contents/")) return JSON.stringify({ content: Buffer.from("name: Deploy\non:\n  push:\n    branches: [main]\n").toString("base64") });
    if (path.includes("/actions/runs")) return JSON.stringify({ workflow_runs: [push] });
    return JSON.stringify([{ sha: "abcdef0123456789", commit: { committer: { date: "2026-12-31T08:51:00Z" } } }]);
  };
  const { main } = await mainFacts(host(gh), "main", []);
  assert.match(main, /Deploy \[push\] : success/);
  assert.doesNotMatch(main, /expected push run missing/);
});
