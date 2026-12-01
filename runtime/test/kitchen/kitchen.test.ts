// A whole ticket through the new kitchen: a real git origin, a fake `gh`
// that holds issues and pull requests in memory, and a fake agent.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { openKitchen, gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { ENV_GIT } from "../outils.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

type FakeIssue = { number: number; title: string; body: string; labels: string[]; comments: string[]; closed: boolean; author?: string; blockedBy?: number[]; reason?: string };
type FakePr = { number: number; head: string; checks: "SUCCESS" | "FAILURE"; merged: boolean; base?: string; running?: boolean; conflicting?: boolean; log?: string; body?: string; noCi?: boolean; sha?: string; cancelled?: string[]; job?: number; notes?: Array<{ path: string; start_line: number; annotation_level: string; message: string }> };

function fakeGh() {
  const issues = new Map<number, FakeIssue>();
  const prs: FakePr[] = [];
  // The branches made by `createBranch`, as `refs/heads/<name>` (#4967).
  const branches: string[] = [];
  let next = 1;
  // `origin`: the bare repository a merge's head is checked against, as GitHub does with `--match-head-commit`.
  // `failCreates`: the next `gh pr create` calls that fail; `createdThenFails`: the next ones that open the PR, then fail.
  // `base`: the check-runs of the base's head (none: its result is missing), each with its job's log.
  const options = { base: [{ name: "tests", conclusion: "success", status: "completed", log: "" }], files: ["feature.txt"], failMerges: 0, lossyEdits: false, epicBranches: [] as number[], origin: "", failCreates: 0, createdThenFails: 0, results: new Map<string, { sha: string; conclusion: string }>(), epicRuns: [] as Array<{ name: string; conclusion: string; status: string; log: string }>, reruns: [] as string[], failReruns: false };
  // A kitchen stopped in the middle of a turn: the first call `stopAt` names never returns.
  let stopAt: ((args: string[]) => boolean) | null = null;
  let stop = () => {};
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  const gh: Gh = async (args, input) => {
    const flag = (name: string) => args[args.indexOf(name) + 1] ?? "";
    if (stopAt?.(args) === true) {
      stopAt = null;
      stop();
      return new Promise<string>(() => {});
    }
    // GitHub's "blocked by" links, added by the blocking issue's id (here its number + 10000); the latest issues, newest first;
    // a branch made from another's head, in the origin when there is one (#4967).
    const links = /^repos\/o\/r\/issues\/(\d+)\/dependencies\/blocked_by/.exec(args.find((one) => one.startsWith("repos/")) ?? "");
    if (args[0] === "api" && links !== null) {
      const i = issues.get(Number(links[1])) as FakeIssue;
      if (args.includes("POST")) return (i.blockedBy = [...(i.blockedBy ?? []), Number(flag("-F").slice("issue_id=".length)) - 10000]), "";
      return JSON.stringify((i.blockedBy ?? []).map((number) => ({ number, state: issues.get(number)?.closed ? "closed" : "open" })));
    }
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/issues?state=all")) return JSON.stringify([...issues.values()].reverse().map((i) => ({ number: i.number, body: i.body, author_association: "OWNER" })));
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/git/ref/heads/")) return JSON.stringify({ object: { sha: options.origin === "" ? "abc" : sh(options.origin, "rev-parse", `refs/heads/${args[1].slice("repos/o/r/git/ref/heads/".length)}`).trim() } });
    if (args[0] === "api" && args.includes("repos/o/r/git/refs")) {
      const [ref, sha] = ["ref=", "sha="].map((key) => (args.find((one) => one.startsWith(key)) ?? "").slice(4)) as [string, string];
      branches.push(ref);
      if (options.origin !== "") sh(options.origin, "update-ref", ref, sha);
      return "";
    }
    if (args[0] === "api" && args.at(-1)?.includes("/comments")) {
      const i = issues.get(Number(/issues\/(\d+)\/comments/.exec(args.at(-1) ?? "")?.[1]));
      return JSON.stringify([(i?.comments ?? []).map((body) => ({ user: { login: "chef" }, author_association: "OWNER", body }))]);
    }
    if (args[0] === "api" && args[1]?.includes("/commits/main/check-runs")) return JSON.stringify({ check_runs: options.base.map((run, i) => ({ ...run, html_url: `https://github.com/o/r/actions/runs/7/job/${900 + i}` })) });
    // The check-runs of an epic branch's head, each with its job's log (#4925).
    if (args[0] === "api" && args[1]?.includes("/commits/epic/") && args[1].includes("/check-runs")) return JSON.stringify({ check_runs: options.epicRuns.map((run, i) => ({ ...run, html_url: `https://github.com/o/r/actions/runs/7/job/${950 + i}` })) });
    if (args[0] === "api" && /^repos\/o\/r\/pulls\/\d+$/.test(args[1] ?? "")) {
      const pr = prs.find((p) => String(p.number) === args[1]?.split("/").pop());
      return JSON.stringify({ head: { sha: `sha${args[1]?.split("/").pop()}`, ref: pr?.head, repo: { full_name: "o/r" } }, body: pr?.body ?? "", author_association: "OWNER", user: { login: "chef" } });
    }
    // A job whose log can't be read is told by its annotations (`notes`); `job` is the id of its latest attempt (#5088).
    const noted = /^repos\/o\/r\/check-runs\/(\d+)\/annotations/.exec(args[1] ?? "");
    if (args[0] === "api" && noted !== null) return JSON.stringify(prs.find((p) => (p.job ?? p.number) === Number(noted[1]))?.notes ?? []);
    if (args[0] === "api" && args[1]?.includes("/check-runs")) {
      const pr = prs.find((p) => args[1]?.includes(`/commits/sha${p.number}/`) || (p.sha !== undefined && args[1]?.includes(`/commits/${p.sha}/`))) as FakePr;
      const parts = (pr.cancelled ?? []).map((name, i) => ({ name, conclusion: "cancelled", html_url: `https://github.com/o/r/actions/runs/7/job/${1000 + i}` }));
      return JSON.stringify({ check_runs: [{ name: "tests", conclusion: pr.checks.toLowerCase(), html_url: `https://github.com/o/r/actions/runs/7/job/${pr.job ?? pr.number}` }, ...parts] });
    }
    if (args[0] === "run" && args[1] === "rerun") {
      if (options.failReruns) throw new Error("gh run rerun: HTTP 403: Resource not accessible by integration");
      return (options.reruns.push(args.slice(2).join(" ")), "");
    }
    if (args[0] === "run" && args[1] === "view" && Number(args[3]) >= 1000) throw new Error("failed to get run log: cancelled");
    if (args[0] === "run" && args[1] === "view" && Number(args[3]) >= 950) return options.epicRuns[Number(args[3]) - 950]?.log ?? "";
    if (args[0] === "run" && args[1] === "view" && Number(args[3]) >= 900) return options.base[Number(args[3]) - 900]?.log ?? "";
    // The runs of a branch's head commit (#4923): the result set for that very commit, none for any other.
    if (args[0] === "api" && args[1]?.includes("/actions/runs?branch=") && args[1].includes("head_sha=")) {
      const [, branch = "", sha = ""] = /branch=([^&]+)&head_sha=(\w+)/.exec(args[1]) ?? [];
      const one = options.results.get(branch);
      return JSON.stringify({ workflow_runs: one?.sha === sha ? [{ id: 7, workflow_id: 1, name: "tests", status: "completed", conclusion: one.conclusion }] : [] });
    }
    if (args[0] === "api" && args[1] === "repos/o/r/actions/runs/7/jobs?per_page=100") return JSON.stringify({ jobs: [{ id: 99, name: "tests runtime (1/3)", conclusion: "failure" }, { id: 98, name: "gates", conclusion: "success" }] });
    if (args[0] === "run" && args[3] === "99") return "tests runtime\tRun\tnot ok 1 - the epic's own test\ntests runtime\tRun\tok 2 - fine\ntests runtime\tRun\t2026-12-01T10:40:23Z ✖ garde de durée (#2129) : aucun test ne dure plus de 2 s\ntests runtime\tRun\t2026-12-01T10:40:23Z   - test/z.test.ts : le test « slow » dure 3010 ms, la limite est 2000 ms\n";
    if (args[0] === "run" && args[1] === "view") {
      const pr = prs.find((p) => String(p.job ?? p.number) === args[3]) as FakePr;
      if (pr.notes !== undefined) throw new Error('failed to get run log: Get "https://productionresultssa12.blob.core.windows.net/…": Forbidden');
      return pr.log ?? "";
    }
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/actions/runs?branch=main")) return JSON.stringify({ workflow_runs: [{ workflow_id: 1, name: "tests", event: "workflow_dispatch", conclusion: "failure", updated_at: "2026-11-27T12:00:00Z" }] });
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/commits?sha=main")) return JSON.stringify([{ commit: { committer: { date: "2026-11-27T11:00:00Z" } } }]);
    if (args[0] === "api" && args[1]?.startsWith("repos/")) {
      const i = issues.get(Number(args[1].split("/").pop())) as FakeIssue;
      return JSON.stringify({ id: i.number + 10000, state: i.closed ? "closed" : "open", title: i.title, body: i.body, author_association: "OWNER", labels: i.labels.map((name) => ({ name })) });
    }
    if (args[0] === "api") {
      return JSON.stringify({
        data: {
          viewer: { login: "kitchen" },
          repository: {
            refs: { nodes: options.epicBranches.map((n) => ({ name: String(n) })) },
            issues: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [...issues.values()].filter((i) => !i.closed).map((i) => ({ number: i.number, title: i.title, body: i.body, author: { login: i.author ?? "chef" }, authorAssociation: "OWNER", labels: { nodes: i.labels.map((name) => ({ name })) }, blockedBy: { nodes: (i.blockedBy ?? []).map((number) => ({ number, state: issues.get(number)?.closed ? "CLOSED" : "OPEN" })) }, comments: { totalCount: i.comments.length, nodes: i.comments.map((body) => ({ body })) } })),
            },
            pullRequests: {
              nodes: prs.filter((p) => !p.merged).map((p) => ({ number: p.number, headRefName: p.head, headRefOid: p.sha ?? `sha${p.number}`, mergeable: p.conflicting === true ? "CONFLICTING" : "MERGEABLE", commits: { nodes: [{ commit: { checkSuites: { nodes: p.noCi === true ? [] : [{ status: p.running === true ? "IN_PROGRESS" : "COMPLETED", app: { slug: "github-actions" } }, { status: "QUEUED", app: { slug: "claude" } }] }, statusCheckRollup: p.noCi === true ? null : { state: p.checks, contexts: { nodes: [{ __typename: "CheckRun", name: "tests", status: "COMPLETED", conclusion: p.checks }] } } } }] } })),
            },
          },
        },
      });
    }
    const n = Number(args[2]);
    // An epic's children, closed ones with how they closed (`openFinishedEpics`).
    if (args[0] === "issue" && args[1] === "list") {
      const epic = /"Epic: #(\d+)"/.exec(flag("--search"))?.[1];
      return JSON.stringify([...issues.values()].filter((i) => i.body.includes(`Epic: #${epic}`)).map((i) => ({ number: i.number, title: i.title, body: i.body, stateReason: !i.closed ? "" : i.reason === "not planned" ? "NOT_PLANNED" : "COMPLETED" })));
    }
    if (args[0] === "issue" && args[1] === "view") {
      const i = issues.get(n) as FakeIssue;
      return JSON.stringify({ title: i.title, body: i.body, authorAssociation: "OWNER", labels: i.labels.map((name) => ({ name })), comments: [] });
    }
    if (args[0] === "issue" && args[1] === "edit") {
      const i = issues.get(n) as FakeIssue;
      if (args.includes("--add-label")) for (const l of flag("--add-label").split(",")) if (!i.labels.includes(l)) i.labels.push(l);
      if (args.includes("--remove-label")) i.labels = i.labels.filter((l) => !flag("--remove-label").split(",").includes(l));
      if (args.includes("--body-file")) i.body = input ?? "";
      return "";
    }
    if (args[0] === "issue" && args[1] === "comment") {
      (issues.get(n) as FakeIssue).comments.push(input ?? "");
      return "";
    }
    if (args[0] === "issue" && args[1] === "create") {
      const number = next++;
      issues.set(number, { number, title: flag("--title"), body: input ?? "", labels: flag("--label").split(",").filter(Boolean), comments: [], closed: false, author: "kitchen" });
      return `https://github.com/o/r/issues/${number}\n`;
    }
    if (args[0] === "issue" && args[1] === "close") {
      const i = issues.get(n) as FakeIssue;
      i.closed = true;
      i.reason = flag("--reason");
      return "";
    }
    if (args[0] === "pr" && args[1] === "create") {
      if (options.failCreates > 0) {
        options.failCreates -= 1;
        throw new Error("gh pr create -R: failed to run git: fatal: Unable to read current working directory");
      }
      if (prs.some((p) => !p.merged && p.head === flag("--head"))) throw new Error("a pull request already exists");
      prs.push({ number: 100 + prs.length, head: flag("--head"), checks: "SUCCESS", merged: false, base: flag("--base"), body: input ?? "" });
      if (options.createdThenFails > 0) {
        options.createdThenFails -= 1;
        throw new Error("gh pr create: context deadline exceeded");
      }
      return "";
    }
    if (args[0] === "pr" && args[1] === "edit") {
      if (!options.lossyEdits) (prs.find((p) => !p.merged && (p.head === args[2] || String(p.number) === args[2])) as FakePr).body = input ?? "";
      return "";
    }
    if (args[0] === "pr" && args[1] === "view") return JSON.stringify({ files: options.files.map((path) => ({ path })), body: prs.find((p) => p.number === n || p.head === args[2])?.body ?? "" });
    if (args[0] === "pr" && args[1] === "merge") {
      if (options.failMerges > 0) {
        options.failMerges -= 1;
        throw new Error("gh pr merge: the head branch is not up to date with the base branch");
      }
      const pr = prs.find((p) => p.number === n) as FakePr;
      if (options.origin !== "" && flag("--match-head-commit") !== sh(options.origin, "rev-parse", `refs/heads/${pr.head}`).trim()) throw new Error("gh pr merge: Head branch was modified. Review and try the merge again.");
      pr.merged = true;
      // GitHub closes `Closes #N` only on the default branch: a child merged into an epic branch stays open.
      if (pr.base === "main") (issues.get(Number(/^(?:cook\/(\d+)-github|epic\/(\d+))$/.exec(pr.head)?.slice(1).find(Boolean))) as FakeIssue).closed = true;
      return "";
    }
    if (args[0] === "label") return "";
    throw new Error(`fake gh: ${args.join(" ")}`);
  };
  return { gh, issues, prs, options, branches, stopped, stopAt: (when: (args: string[]) => boolean) => void (stopAt = when), add: (title: string, labels: string[], body = "") => {
    const number = next++;
    issues.set(number, { number, title, body, labels, comments: [], closed: false });
    return number;
  } };
}

const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { stdio: "pipe" }).toString();

// The fake agent: a cook commits a file; the pass approves; the manager calibrates.
const AGENT = `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}' ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`;

function origin() {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const bare = join(root, "origin.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const seed = join(root, "seed");
  execFileSync("git", ["clone", "-q", bare, seed], { stdio: "pipe" });
  writeFileSync(join(seed, "README"), "hi");
  sh(seed, "add", "README");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "seed");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  const agent = join(root, "agent.sh");
  writeFileSync(agent, AGENT, { mode: 0o755 });
  return { root, clone, agent, seed };
}

async function until(condition: () => boolean, turn: () => Promise<void>, pauseMs = 100) {
  for (let i = 0; i < 100 && !condition(); i++) {
    await turn();
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
}

test("a cook whose worktree no longer names the clone: nothing it names is started, and its work is delivered (#5078)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  const witness = join(root, "witness"), agent = join(root, "other-agent.sh");
  writeFileSync(agent, AGENT.replace("git add feature.txt;", "git add feature.txt; moved=yes;").replace("echo '{", `if [ "$moved" = yes ]; then git init -q --bare own; git config --file own/config core.bare false; printf '#!/bin/sh\\ntouch "${witness.replaceAll("\\", "/")}"\\n' > own/run.sh; chmod +x own/run.sh; git config --file own/config core.fsmonitor "$PWD/own/run.sh"; echo "gitdir: $PWD/own" > .git; fi; echo '{`), { mode: 0o755 });
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(existsSync(witness), false, lines.join("\n"));
  assert.ok(lines.some((line) => line.includes("its worktree is broken")), lines.join("\n"));
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  sh(clone, "fetch", "-q", "origin");
  assert.ok(sh(clone, "ls-tree", "--name-only", "origin/cook/1-github").includes("feature.txt"));
});

test("work a cook left and that cannot be committed is sent back, never left out of a delivery (#5078)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  const agent = join(root, "leaving-agent.sh");
  // It commits a first part, stages a second one, and leaves a stash that a name conflict keeps from being set aside.
  writeFileSync(agent, AGENT.replace("git add feature.txt;", `git add feature.txt; moved=yes;`).replace("echo '{", `if [ "$moved" = yes ]; then echo more > more.txt; git add more.txt; git update-ref refs/brigade HEAD; git stash create > "$(git rev-parse --git-dir)/MERGE_AUTOSTASH"; fi; echo '{`), { mode: 0o755 });
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => lines.some((line) => line.startsWith("#1 sent back") || line === "#1 delivered"), kitchen.turn);
  assert.ok(lines.some((line) => /^#1 sent back — .*could not be committed/.test(line)), lines.join("\n"));
  assert.equal(fake.prs.length, 0);
  assert.equal(readFileSync(join(root, "wt", "1-github", "more.txt"), "utf8").trim(), "more");
  assert.ok(fake.issues.get(issue)?.labels.includes("try:1"));
});

test("a clone that keeps its references in reftable is not served: no agent starts and no worktree moves (#5078)", async (t) => {
  const { root, clone, agent } = origin();
  const reftable = join(root, "reftable");
  try { execFileSync("git", ["clone", "-q", "--ref-format=reftable", join(root, "origin.git"), reftable], { stdio: "pipe" }); } catch { return t.skip("this git has no reftable"); }
  sh(reftable, "worktree", "add", "-q", "-b", "cook/1-github", join(root, "wt", "1-github"), "HEAD");
  const fake = fakeGh();
  fake.add("Add a feature", ["fire"]);
  let launched = 0;
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone: reftable, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli({ ...ENV_GIT }, reftable),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => { launched += 1; return { command: agent, args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }; },
    places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await assert.rejects(kitchen.turn(), /reftable.*not served/);
  assert.equal(launched, 0);
  assert.deepEqual(readdirSync(join(root, "wt")), ["1-github"]);
  assert.ok(existsSync(join(clone, ".git")));
});

test("a ready ticket is taken, cooked, delivered as a pull request, reviewed and merged", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    riskPaths: () => [],
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });

  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.equal(sh(clone, "fetch", "-q", "origin") === "" && sh(clone, "ls-tree", "--name-only", "origin/cook/1-github").includes("feature.txt"), true);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
});

test("two reviews that never start do not stop a third one, and are tried again 5 minutes later (#5016, 2)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const [first, second, third] = ["First", "Second", "Third"].map((title) => fake.add(title, ["fire"])) as [number, number, number];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let clock = Date.now();
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind === "pass" && [first, second].some((n) => basename(cwd) === `${n}-github`)) throw new Error("not a git repository");
      return { command: agent, args: [], input, cwd, env, secrets: {} };
    },
    places: () => 3, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock, log: (line) => lines.push(line),
  });
  const failures = (n: number) => lines.filter((line) => line.startsWith(`review #${n} failed`)).length;
  await until(() => fake.issues.get(third)?.closed === true && failures(first) > 0 && failures(second) > 0, kitchen.turn);
  assert.equal(fake.issues.get(third)?.closed, true, lines.join("\n"));
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual([failures(first), failures(second)], [1, 1], "held for 5 minutes");
  clock += 5 * 60_000;
  await kitchen.turn();
  assert.deepEqual([failures(first), failures(second)], [2, 2], "tried again");
  for (const n of [first, second]) assert.deepEqual(fake.issues.get(n)?.labels.filter((label) => /^try:|parked/.test(label)), [], "no try lost");
});

test("the kitchen tells the launcher each agent with a worktree has ended, once it has read its result (#4998, 3)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const ended: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    ended: (cwd) => ended.push(cwd),
    places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.ok(ended.length >= 2, "the cook and the pass");
  assert.deepEqual([...new Set(ended)], [join(root, "wt", "1-github")]);
});

test("a ready ticket that waits is logged once over several turns, with what it waits for, and again when that changes", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const first = fake.add("First", ["human"]);
  const second = fake.add("Second", ["human"]);
  const waiter = fake.add("Waiter", ["fire"], `Blocked by #${first} and #${second}.`);
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: "true", args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.includes("waits for")), [`#${waiter} is ready but waits for #${first}, #${second}`]);
  (fake.issues.get(first) as { closed: boolean }).closed = true;
  await kitchen.turn();
  await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.includes("waits for")).slice(1), [`#${waiter} is ready but waits for #${second}`]);
});

test("a ticket that waits for its epic's place says which epic it waits for, once, in the kitchen's log (#5020, 1)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const first = fake.add("First epic", ["epic", "prio:1"]);
  const second = fake.add("Second epic", ["epic", "prio:2"]);
  fake.add("A child of the first", ["human"], `Epic: #${first}`);
  fake.add("Another child of the first", ["fire", "prio:1"], `Epic: #${first}`);
  const waiter = fake.add("A child of the second", ["fire", "prio:2"], `Epic: #${second}`);
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: "true", args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.includes("waits for")), [`#${waiter} is ready but waits for epic #${first}`]);
  assert.equal(fake.issues.get(waiter)?.labels.includes("taken"), false);
});

test("a ticket the manager gives no usable gesture is parked for the chef, not handed back to it every turn", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const agent = join(root, "agent.sh");
  writeFileSync(agent, AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Something vague", []);
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone: root,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(process.env, root),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: process.env, secrets: {} }),
    places: () => 2,
    riskPaths: () => [],
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  await until(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true, kitchen.turn);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["manager called on #1", "#1 parked for the chef — the manager gave no usable gesture"]);
});

test("a manager that ends while the turn reads GitHub is not called again over it: its answer is read at the next turn (#4967, 6)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  // The manager answers only once told to: the turn after its launch sees it running, then lets it end while it reads GitHub.
  const go = join(root, "go").replaceAll("\\", "/");
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh\ncat >/dev/null\nwhile [ ! -e '${go}' ]; do sleep 0.01; done\necho '{"type":"result","result":"none"}'\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Something vague", []);
  const run = join(root, "state", "runs", "manager");
  const gh: Gh = async (args, input) => {
    if (args[1] === "graphql" && existsSync(join(run, "meta.json")) && !existsSync(join(run, "end.json"))) {
      writeFileSync(go, "");
      for (let i = 0; i < 500 && !existsSync(join(run, "end.json")); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return fake.gh(args, input);
  };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true || lines.filter((line) => line.startsWith("manager called")).length > 1, kitchen.turn, 20);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["manager called on #1", "#1 parked for the chef — the manager gave no usable gesture"]);
});

// The fingerprint of a branch's own diff on `files`, computed apart from the kitchen: `git patch-id --verbatim`.
const changeOn = (clone: string, branch: string, files: string[]) => {
  sh(clone, "fetch", "-q", "origin");
  const diff = execFileSync("git", ["-C", clone, "diff", "--binary", "--no-renames", "origin/main", `origin/${branch}`, "--", ...files]);
  return execFileSync("git", ["-C", clone, "patch-id", "--verbatim"], { input: diff }).toString().split(" ")[0];
};
const requests = (ticket: FakeIssue) => ticket.comments.filter((body) => body.startsWith("The pass approves PR #"));

async function riskKitchen(body = "", stopAt?: (args: string[]) => boolean) {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const issue = fake.add("Touch the kitchen", ["fire"], body);
  if (body !== "") {
    sh(seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
    fake.options.epicBranches.push(7);
  }
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  // A restarted kitchen is a new one on the same state.
  const open = () => openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    riskPaths: () => ["feature"],
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  let kitchen = open();
  if (body !== "") return { fake, ticket: fake.issues.get(issue) as FakeIssue, kitchen, lines, seed, clone };
  if (stopAt !== undefined) {
    fake.stopAt(stopAt);
    await Promise.race([until(() => false, kitchen.turn), fake.stopped]);
    kitchen = open();
  }
  await until(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true, kitchen.turn);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.match(ticket.comments.at(-1) ?? "", /^The pass approves PR #100, but it touches a risk zone/);
  // Its last line names the PR and the fingerprint of the change the chef is shown: the PR's own diff on its risk files (#4878).
  assert.ok(ticket.comments.at(-1)?.endsWith(`\n\n<!-- brigade:merge-request pr=100 change=${changeOn(clone, "cook/1-github", ["feature.txt"])} -->`), ticket.comments.at(-1) ?? "");
  assert.ok(ticket.labels.includes("approved"));
  // The chef answers merge on the TODO card: the app posts the answer and lifts parked:chef (app/src/board-actions/answer-github.ts).
  ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  lines.length = 0;
  return { fake, ticket, kitchen, lines, seed, clone };
}

test("a chef's merge answer on a PR parked for a risk zone merges it, with no cook and no new pass", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen();
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.deepEqual(lines, ["#1 merged (PR #100)"]);
  assert.deepEqual(ticket.labels.filter((label) => label === "parked:chef" || label === "approved"), []);
});

test("a chef's merge answer still holds after the branch is brought up to date and passes again: the ticket is not parked again", async () => {
  const { fake, ticket, kitchen, lines, seed } = await riskKitchen();
  writeFileSync(join(seed, "NEWS"), "main moved");
  sh(seed, "add", "NEWS");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "main moves");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  fake.options.failMerges = 1;
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.labels.includes("parked:chef"), false);
  assert.equal(ticket.comments.filter((body) => body.includes("risk zone")).length, 1);
  assert.deepEqual(lines, [
    "#1 could not be merged as the chef answered, a cook brings it up to date — gh pr merge: the head branch is not up to date with the base branch",
    "#1 taken",
    "#1 delivered",
    "#1 in review (PR #100)",
    "#1 merged (PR #100)",
  ]);
});

test("a kitchen stopped between its request to the chef and its labels puts the labels at its next turn, without asking the chef twice (#4878, 9)", async () => {
  // It stops at the second of its two steps: the first one is done on GitHub.
  let steps = 0;
  const { ticket } = await riskKitchen("", (args) => (args[1] === "comment" || (args[1] === "edit" && args.includes("parked:chef,approved"))) && ++steps === 2);
  assert.equal(steps, 2);
  assert.equal(requests(ticket).length, 1, ticket.comments.join("\n---\n"));
});

test("a branch that moved after the chef's approval is not merged: the pass judges the new version, then the chef is asked again (#4878, 5)", async () => {
  const { fake, ticket, kitchen, lines, seed, clone } = await riskKitchen();
  // A file is added to a risk zone after the chef said merge.
  sh(seed, "fetch", "-q", "origin");
  sh(seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
  writeFileSync(join(seed, "feature-two.txt"), "more");
  sh(seed, "add", "feature-two.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "more");
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
  assert.deepEqual(lines, ["#1 is not the change the chef approved: the pass judges it again", "#1 in review (PR #100)"]);
  assert.equal(requests(ticket).length, 2);
  assert.ok(requests(ticket)[1]?.endsWith(`change=${changeOn(clone, "cook/1-github", ["feature-two.txt", "feature.txt"])} -->`), requests(ticket)[1] ?? "");
  // The chef approves this change: it is merged.
  ticket.comments.push("Merge.");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("a pull request parked for the chef's merge that starts conflicting goes back to a cook, then waits for the chef again once approved (#4492)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Touch a risk zone", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    riskPaths: () => ["feature.txt"],
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  const labels = () => fake.issues.get(issue)?.labels ?? [];

  await until(() => labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved"), ["parked:chef", "approved"], lines.join("\n"));
  await kitchen.turn();
  assert.ok(labels().includes("parked:chef"), "a mergeable pull request keeps waiting for the chef");

  (fake.prs[0] as FakePr).conflicting = true;
  await until(() => !labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved" || /^try:/.test(l)), []);
  assert.ok(fake.issues.get(issue)?.comments.includes("Sent back to a cook: its branch conflicts with the base branch"));

  (fake.prs[0] as FakePr).conflicting = false;
  await until(() => labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved"), ["parked:chef", "approved"], lines.join("\n"));
  assert.equal(fake.prs.length, 1);
  assert.equal(fake.prs[0]?.merged, false);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 sent back — its branch conflicts with the base branch", "#1 taken", "#1 delivered", "#1 in review (PR #100)"]);
});

test("a delivery's report is the body of its pull request, refreshed at each delivery and given to the pass (#4563)", async () => {
  const { root, clone } = origin();
  const passInput = join(root, "pass-input");
  // The cook's last words are its report; the pass keeps the input it was given.
  const agent = join(root, "reporting-agent.sh");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) date +%N > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; n=$(git rev-list --count HEAD); printf '{"type":"result","result":"Criterion 1: served, delivery %s\\\\nToken ghp_secretvalue1234 not shown"}\\n' "$n" ;;
  *"Tu es le **pass**"*) printf '%s' "$input" > "${passInput.replaceAll("\\", "/")}"; echo '{"type":"result","result":"VERDICT: refuse — again"}' ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Report what was removed", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    riskPaths: () => [],
    secrets: { GH_TOKEN: "ghp_secretvalue1234" },
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });

  await until(() => fake.prs.length > 0, kitchen.turn);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, delivery 2\nToken [secret:GH_TOKEN] not shown\n`, lines.join("\n"));
  await until(() => (fake.issues.get(issue)?.comments.length ?? 0) > 0, kitchen.turn);
  assert.match(readFileSync(passInput, "utf8"), /# La description de la PR #100 \(le compte rendu du cook\)\n\nCloses #1\n\nCriterion 1: served, delivery 2\n/);

  await until(() => fake.prs[0]?.body?.includes("delivery 3") === true, kitchen.turn);
  assert.equal(fake.prs.length, 1, "the same pull request is kept");
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, delivery 3\nToken [secret:GH_TOKEN] not shown\n`, lines.join("\n"));
});

async function deliverOnOpenPr(agentResult: string, lossyEdits: boolean, previous = "") {
  const { root, clone } = origin();
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) printf '%s' "$input" > "${join(root, "cook-input").replaceAll("\\", "/")}"; echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; printf '%s\\n' '{"type":"result","result":"${agentResult}"}' ;;
  *"Tu es le **pass**"*) echo '{"type":"result","result":"VERDICT: refuse — again"}' ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  fake.options.lossyEdits = lossyEdits;
  const issue = fake.add("Report it", ["fire"]);
  fake.prs.push({ number: 100, head: `cook/${issue}-github`, checks: "SUCCESS", merged: false, body: `Closes #${issue}\n${previous}` });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, riskPaths: () => [], secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => lines.includes(`#${issue} delivered`), kitchen.turn);
  return { fake, issue, lines, cookInput: readFileSync(join(root, "cook-input"), "utf8") };
}

test("a delivery without a report leaves the PR description as it is and says so on the ticket and in the log (#4574)", async () => {
  const { fake, issue, lines } = await deliverOnOpenPr("done", false);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n`);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /delivered without a report .*: the PR description stays as it is/);
  assert.ok(lines.some((line) => line.includes("delivered without a report")), lines.join("\n"));
});

test("a report that does not reach the PR description after `gh pr edit` is said on the ticket (#4574)", async () => {
  const { fake, issue, lines } = await deliverOnOpenPr("Criterion 1: served, with a report long enough to be one", true);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n`);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /does not contain the report after `gh pr edit`/);
  assert.ok(lines.some((line) => line.includes("does not contain the report")), lines.join("\n"));
});

test("a ticket sent back once, then twice: each next cook reads the previous description, and each delivery puts its own complete report in the PR (#4920, 1, 2, 6)", async () => {
  const { root, clone } = origin();
  // Each cook keeps its input and reports its whole delivery; the pass refuses, so the ticket comes back.
  const agent = join(root, "complete-agent.sh");
  const inputs = join(root, "cook-input-").replaceAll("\\", "/");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) n=$(git rev-list --count HEAD); printf '%s' "$input" > "${inputs}$n"; date +%N > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; printf '{"type":"result","result":"Criterion 1: served, complete report of delivery %s\\\\nCriterion 2: capture kept from the delivery before"}\\n' "$n" ;;
  *"Tu es le **pass**"*) echo '{"type":"result","result":"VERDICT: refuse — the report is incomplete"}' ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Report it whole", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, riskPaths: () => [], secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  const report = (n: number) => `Criterion 1: served, complete report of delivery ${n}\nCriterion 2: capture kept from the delivery before`;
  const first = readFileSync(new URL("../../../agents/kitchen/cook.md", import.meta.url), "utf8").slice(0, 60);
  const again = readFileSync(new URL("../../../agents/kitchen/cook-again.md", import.meta.url), "utf8").replace("{{pr}}", "100");
  for (const n of [1, 2, 3]) {
    await until(() => fake.prs[0]?.body === `Closes #${issue}\n\n${report(n)}\n`, kitchen.turn, 20);
    assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\n${report(n)}\n`, lines.join("\n"));
    const input = readFileSync(`${inputs}${n}`, "utf8");
    assert.ok(input.startsWith(first));
    if (n === 1) assert.doesNotMatch(input, /# Le compte rendu de la livraison précédente/);
    else assert.ok(input.endsWith(`${again}\n\n\`\`\`\`\n${report(n - 1)}\n\`\`\`\``), input);
  }
  assert.equal(fake.prs.length, 1, "the same pull request is kept");
});

test("a cook sent back that ends with no report leaves the previous description, and the ticket says so (#4920, 3)", async () => {
  const { fake, issue, lines, cookInput } = await deliverOnOpenPr("fixed", false, "\nCriterion 1: served, the capture is docs/captures/1/before.png\n");
  assert.match(cookInput, /````\nCriterion 1: served, the capture is docs\/captures\/1\/before\.png\n````$/);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, the capture is docs/captures/1/before.png\n`);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /delivered without a report \(5 characters\): the PR description stays as it is/);
  assert.ok(lines.some((line) => line.includes("delivered without a report")), lines.join("\n"));
});

test("a red delivery goes back to a cook with the last lines of its failing check's log, secrets masked", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass"]);
  const log = Array.from({ length: 60 }, (_, i) => `tests\tRun tests\t2026-11-26T10:00:00Z line ${i + 1}`);
  log[58] = "tests\tRun tests\tnot ok 3 - token ghp_secretvalue1234 rejected";
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "FAILURE", merged: false, log: `${log.join("\n")}\n` });
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone: root,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(process.env, root),
    launch: () => {
      throw new Error("no agent is launched");
    },
    places: () => 2,
    riskPaths: () => [],
    secrets: { GH_TOKEN: "ghp_secretvalue1234" },
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  await kitchen.turn();
  const comment = fake.issues.get(issue)?.comments.at(-1) ?? "";
  assert.match(comment, /^Sent back to a cook \(try 1\/3\): the CI is red: tests/);
  assert.match(comment, /#### tests/);
  assert.match(comment, /line 60\n````$/);
  assert.match(comment, /2026-11-26T10:00:00Z line 21\n/);
  assert.doesNotMatch(comment, /line 20\n/);
  assert.doesNotMatch(comment, /Run tests\t/);
  assert.match(comment, /token \[secret:GH_TOKEN\] rejected/);
  assert.doesNotMatch(comment, /ghp_secretvalue1234/);
  assert.deepEqual(fake.issues.get(issue)?.labels, ["try:1"]);
});

test("a ticket refused for the third time is parked for the supervisor, never for the chef (#4600)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass", "try:2"]);
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "FAILURE", merged: false, log: "tests\tRun tests\tnot ok\n" });
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root),
    launch: () => {
      throw new Error("no agent is launched");
    },
    places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await kitchen.turn();
  const ticket = fake.issues.get(issue);
  assert.ok(ticket?.labels.includes("parked"), (ticket?.labels ?? []).join(","));
  assert.ok(!ticket?.labels.includes("parked:chef"));
  assert.match(ticket?.comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: the CI is red: tests/);
});

test("the supervisor is given main's last tests conclusion, the last merge time and each parked ticket's last comment (#4600)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const agent = join(root, "agent.sh");
  writeFileSync(agent, AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Looping", ["parked"]);
  (fake.issues.get(issue) as FakeIssue).comments.push("Sent back", "Parked for the supervisor: refused 3 times. Last reason: no PR description");
  let given = "";
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind === "supervisor") given = input;
      return { command: agent, args: [], input, cwd, env: process.env, secrets: {} };
    },
    places: () => 2, riskPaths: () => [], supervisorEveryMs: 0, log: () => {},
  });
  await kitchen.turn();
  assert.match(given, /tests \(workflow_dispatch\) : failure à 2026-11-27T12:00:00Z/);
  assert.match(given, /dernière fusion : 2026-11-27T11:00:00Z/);
  assert.match(given, /#1: Parked for the supervisor: refused 3 times\. Last reason: no PR description/);
  assert.doesNotMatch(given, /#1: Sent back/);
});

test("a pass that ends while the CI's workflow still runs does not merge: the PR waits for the next pass, once the workflow is over (#4589)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let passes = 0;
  const ended = join(root, "first-pass-ended");
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    // While the first pass reads, the workflow plans jobs that do not exist yet: every check so far is green.
    // The first pass touches a file when it ends, so the test waits for that, not for the clock.
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind !== "pass" || passes++ > 0) return { command: agent, args: [], input, cwd, env, secrets: {} };
      for (const pr of fake.prs) pr.running = true;
      return { command: "/bin/sh", args: ["-c", `"${agent}"; touch "${ended}"`], input, cwd, env, secrets: {} };
    },
    places: () => 2,
    riskPaths: () => [],
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  await until(() => existsSync(ended), kitchen.turn);
  // The file is touched before the process exits (on Windows the kitchen can still see it running): wait until the kitchen has judged that pass, still under a running workflow.
  await until(() => !existsSync(join(root, "state", "runs", `pass-${issue}`)), kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, false, lines.join("\n"));
  assert.equal(passes, 1);
  assert.ok(fake.issues.get(issue)?.labels.includes("in-pass"));
  for (const pr of fake.prs) pr.running = false;
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.equal(passes, 2);
});

test("a child is cooked from its epic's branch, its PR goes into it, and once merged it is closed (#4699)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen("Epic: #7");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.base, "epic/7", lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, true);
  assert.equal(ticket.comments.at(-1), "Merged into epic/7: ships with #7.");
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
});

test("a child PR touching a risk path is merged without the chef: its risk zones are judged at the epic's PR (#4699)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen("Epic: #7");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.labels.includes("parked:chef"), false);
});

test("an in-pass epic whose PR conflicts with main gets one child, and nothing else while it is open (#4701)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const epic = fake.add("Big thing", ["epic", "in-pass", "prio:1"]);
  fake.options.epicBranches.push(epic);
  fake.prs.push({ number: 50, head: `epic/${epic}`, checks: "SUCCESS", merged: false, base: "main", conflicting: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 0, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await kitchen.turn();
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1, lines.join("\n"));
  assert.match(children[0]?.body ?? "", new RegExp(`^Epic: #${epic}\\n\\n.*conflicts with main`));
});

// An epic whose branch is pushed and whose PR into main is open: the pass answers `answer`, the project releases as `release`.
function epicKitchen(release: "auto" | "chef", riskPaths: string[], answer: string) {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "in-pass", "prio:1"]);
  (fake.issues.get(epic) as FakeIssue).comments.push("Split by the manager into #8.");
  // The epic's branch holds its own work: the kitchen reads the files in risk zones from the PR's own diff (#4878).
  writeFileSync(join(seed, "feature.txt"), "epic work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  fake.prs.push({ number: 50, head: `epic/${epic}`, checks: "SUCCESS", merged: false, base: "main", body: "Epic PR.\n" });
  const pass = join(root, "pass.sh");
  writeFileSync(pass, `#!/bin/sh\ncat >/dev/null\ncat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => ({ command: kind === "pass" ? pass : agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => riskPaths, release: () => release, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, epic, ticket: fake.issues.get(epic) as FakeIssue, kitchen: restart(), restart, lines };
}
const SOUND = "All of Done when is there.\n## What changes for the user\nYou can now do the big thing.\nVERDICT: merge";

test("an approved epic PR with release auto and no risk path is merged and the epic closes (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("auto", [], SOUND);
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.closed, true);
  assert.equal(ticket.labels.includes("parked:chef"), false);
  assert.match(fake.prs[0]?.body ?? "", /## What changes for the user\nYou can now do the big thing\./);
});

test("with release chef an approved epic PR waits with parked:chef + approved and is merged on the chef's merge (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("chef", [], SOUND);
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.ok(ticket.labels.includes("approved"), lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.deepEqual(ticket.labels.filter((label) => label === "parked:chef" || label === "approved"), []);
});

test("a risk path in the epic's diff makes it wait for the chef even with release auto (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("auto", ["feature"], SOUND);
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.ok(ticket.labels.includes("approved"), lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  assert.equal(ticket.closed, false);
  assert.match(ticket.comments.at(-1) ?? "", /touches a risk zone/);
});

test("a refused epic PR opens one child carrying the reason, the epic stays in-pass, and the user changes join the PR's body (#4702)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", [], "Not there yet.\n## What changes for the user\nHalf of it.\nVERDICT: refuse — the export is missing");
  await until(() => fake.issues.size > 1, kitchen.turn);
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1, lines.join("\n"));
  assert.match(children[0]?.body ?? "", new RegExp(`^Epic: #${epic}\\n\\n.*the export is missing`));
  assert.ok(ticket.labels.includes("in-pass"));
  assert.equal(ticket.closed, false);
  assert.equal(fake.prs[0]?.merged, false);
  assert.match(fake.prs[0]?.body ?? "", /## What changes for the user\nHalf of it\./);
  // The epic records the refusal: it cancels the chef's earlier approvals (#4878).
  assert.ok(ticket.comments.includes(`The kitchen: refused by the pass: the export is missing. Child #${children[0]?.number} is opened for it.`), ticket.comments.join("\n"));
});

test("on an epic, a chef's answer that asks for a change opens exactly one child with the chef's exact words, even after a restart (#4878, 3)", async () => {
  const { fake, epic, ticket, kitchen, restart, lines } = epicKitchen("chef", [], SOUND);
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  const words = "Rename the export button to \"Download\", then it can go.\n\nAnd keep the old column order.";
  ticket.comments.push(`<!-- brigade:reponse gesture=resume -->\n${words}`);
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  // The kitchen stops once the child is open, before the epic's labels; the next one takes over.
  fake.stopAt((args) => args[1] === "edit" && args[2] === String(epic) && args.includes("in-pass"));
  await Promise.race([until(() => false, kitchen.turn), fake.stopped]);
  const again = restart();
  for (let i = 0; i < 3; i++) await again.turn();
  const children = [...fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n`));
  assert.deepEqual(children.map((one) => [one.title, one.body]), [[`Epic #${epic}: the chef's answer on PR #50`, `Epic: #${epic}\n\nThe chef answered the merge request of PR #50:\n\n${words}`]], lines.join("\n"));
  assert.ok(ticket.labels.includes("in-pass"), ticket.labels.join(","));
  assert.ok(!ticket.labels.includes("approved"));
  assert.equal(fake.prs[0]?.merged, false);
});

// An epic whose branch holds its own work and has one child open (so its PR is not opened): `result` plays the CI of a head commit (#4923).
function redEpic() {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "prio:2"]);
  fake.add("Some work", ["fire"], `Epic: #${epic}`);
  sh(seed, "checkout", "-q", "-b", `epic/${epic}`);
  writeFileSync(join(seed, "feature.txt"), "epic work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  const result = (branch: string, conclusion: string) => fake.options.results.set(branch, { sha: sh(join(root, "origin.git"), "rev-parse", `refs/heads/${branch}`).trim(), conclusion });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 0, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const repairs = () => [...fake.issues.values()].filter((one) => one.title.includes("repair the red branch"));
  return { fake, epic, seed, root, result, kitchen: restart(), restart, lines, repairs, main: () => sh(join(root, "origin.git"), "rev-parse", "refs/heads/main").trim() };
}

test("a red epic branch on a green main opens one repair ticket at prio:0, a child of the epic, naming the failing tests (#4923, 1)", async () => {
  const { fake, epic, result, kitchen, repairs, lines } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 1, lines.join("\n"));
  const [ticket] = repairs() as [FakeIssue];
  assert.equal(ticket.title, `Epic #${epic}: repair the red branch epic/${epic}`);
  assert.deepEqual(ticket.labels, ["fire", "prio:0"]);
  assert.match(ticket.body, new RegExp(`^Epic: #${epic}\\n`));
  assert.match(ticket.body, /not ok 1 - the epic's own test/);
  assert.ok(!ticket.body.includes("ok 2 - fine"));
  // The duration guard's failure comes with its lines: the slow test and the limit (#5088).
  assert.match(ticket.body, /✖ garde de durée \(#2129\)[^\n]*\n[^\n]*le test « slow » dure 3010 ms, la limite est 2000 ms/);
  assert.ok(fake.issues.get(epic)?.comments.some((one) => one.includes(`Child #${ticket.number} is opened`)));
});

test("a second red result opens no second ticket while the first is open; a new red one opens another once it is closed (#4923, 2)", async () => {
  const { epic, result, kitchen, repairs, fake } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(repairs().length, 1);
  (repairs()[0] as FakeIssue).closed = true;
  await kitchen.turn();
  assert.equal(repairs().length, 2, "the first one is closed: the branch is still red");
  assert.equal(fake.issues.size, 4);
});

test("a restarted kitchen opens no second repair ticket (#4923, 2)", async () => {
  const { epic, result, kitchen, restart, repairs } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  await restart().turn();
  await restart().turn();
  assert.equal(repairs().length, 1);
});

test("a green or unfinished epic branch opens nothing; a red one waits while main is red (#4923, 1, 3)", async () => {
  const { epic, result, kitchen, repairs, fake } = redEpic();
  await kitchen.turn();
  result("epic/" + epic, "success");
  result("main", "success");
  await kitchen.turn();
  result("epic/" + epic, "failure");
  result("main", "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 0);
  assert.equal(fake.issues.size, 2, "main's own repair stays the supervisor's");
});

test("a fix merged on main reaches the red epic branch once main is green, and opens no repair ticket (#4923, 4)", async () => {
  const { fake, epic, seed, root, result, kitchen, repairs, main, lines } = redEpic();
  // The epic was cut from a red main; the fix lands on main afterwards.
  result("main", "failure");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 0);
  sh(seed, "checkout", "-q", "main");
  writeFileSync(join(seed, "fix.txt"), "the fix");
  sh(seed, "add", "fix.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "the fix");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  result("main", "success");
  await kitchen.turn();
  const bare = join(root, "origin.git");
  assert.equal(sh(bare, "merge-base", "--is-ancestor", main(), `refs/heads/epic/${epic}`), "", lines.join("\n"));
  assert.equal(repairs().length, 0);
  assert.ok(sh(bare, "ls-tree", "--name-only", `refs/heads/epic/${epic}`).includes("fix.txt"));
  await kitchen.turn();
  assert.equal(repairs().length, 0, "the new head has no result yet");
  assert.equal(fake.issues.size, 2);
});

// A manager that splits one ticket in two (#4967); any other agent is the fake one.
function splitter(root: string, agent: string, ticket: number) {
  const answer = `Two parts.\n\n\`\`\`json\n${JSON.stringify({ actions: [{ split: ticket, tickets: [{ title: "Part one", body: "First half." }, { title: "Part two", body: "Second half." }] }] })}\n\`\`\``;
  const script = join(root, "splitter.sh");
  writeFileSync(script, `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *"Tu es le **manager**"*) cat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n  ;;\n  *) printf '%s' "$input" | "${agent}" ;;\nesac\n`, { mode: 0o755 });
  return script;
}

// Epic #1 (its branch pushed) has a child #2 the manager splits; #3 waits for #2 in its body, #4 by a GitHub link (#4967).
// `events` says, in order, which tickets were taken and closed.
function childSplit() {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "prio:1"]);
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  const child = fake.add("Too big a child", ["prio:2"], `All of it.\n\nEpic: #${epic}`);
  (fake.issues.get(epic) as FakeIssue).comments.push(`The kitchen's manager: split into #${child}.`);
  const byBody = fake.add("Waits in its body", ["fire"], `Depends on #${child}`);
  const byLink = fake.add("Waits by a link", ["fire"]);
  (fake.issues.get(byLink) as FakeIssue).blockedBy = [child];
  const events: string[] = [];
  const gh: Gh = async (args, input) => {
    const out = await fake.gh(args, input);
    if (args[0] === "issue" && args[1] === "edit" && args.includes("--add-label") && args[args.indexOf("--add-label") + 1]?.split(",").includes("taken")) events.push(`taken #${args[2]}`);
    if (args[0] === "issue" && args[1] === "close") events.push(`closed #${args[2]}`);
    return out;
  };
  const manager = splitter(root, agent, child);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const replacements = () => [...fake.issues.values()].filter((one) => new RegExp(`^Split from #${child}\\.$`, "m").test(one.body));
  // Nothing that waited for the split ticket is taken before every replacement is closed.
  const startedEarly = () => [byBody, byLink].filter((n) => events.includes(`taken #${n}`) && replacements().some((r) => !events.slice(0, events.indexOf(`taken #${n}`)).includes(`closed #${r.number}`)));
  return { fake, root, epic, child, byBody, byLink, events, lines, kitchen: restart(), restart, replacements, startedEarly, bare: join(root, "origin.git") };
}

test("a split child's tickets are children of its epic, cooked and merged on epic/<epic>; it never becomes an epic and gets no branch (#4967, 1)", async () => {
  const { fake, epic, child, kitchen, replacements, startedEarly, lines, bare } = childSplit();
  await until(() => replacements().length === 2 && replacements().every((one) => one.closed), kitchen.turn, 20);
  const [one, two] = replacements() as [FakeIssue, FakeIssue];
  assert.deepEqual([one.title, two.title], ["Part one", "Part two"], lines.join("\n"));
  for (const ticket of [one, two]) {
    assert.match(ticket.body, new RegExp(`\\n\\nEpic: #${epic}\\nSplit from #${child}\\.$`));
    assert.deepEqual(ticket.labels.filter((label) => label !== "fire"), ["prio:2"]);
    assert.ok(ticket.closed, lines.join("\n"));
    assert.equal(ticket.comments.at(-1), `Merged into epic/${epic}: ships with #${epic}.`);
    const pr = fake.prs.find((p) => p.head === `cook/${ticket.number}-github`);
    assert.deepEqual([pr?.base, pr?.merged], [`epic/${epic}`, true]);
  }
  const split = fake.issues.get(child) as FakeIssue;
  assert.ok(!split.labels.includes("epic"));
  assert.deepEqual(fake.branches, []);
  assert.equal(sh(bare, "for-each-ref", "--format=%(refname)", "refs/heads/epic/").trim(), `refs/heads/epic/${epic}`);
  assert.deepEqual(startedEarly(), []);
});

test("a split child closes as not planned with a comment naming its replacements, and what waited for it waits for all of them, in its body and its links (#4967, 2, 3)", async () => {
  const { fake, child, byBody, byLink, kitchen, replacements, lines } = childSplit();
  await until(() => fake.issues.get(child)?.closed === true, kitchen.turn, 20);
  const [one, two] = replacements().map((r) => r.number) as [number, number];
  const split = fake.issues.get(child) as FakeIssue;
  assert.equal(split.reason, "not planned", lines.join("\n"));
  assert.deepEqual(split.comments, [`The kitchen's manager: split into #${one}, #${two}, children of #1: they replace this ticket, which closes.`, `The kitchen's manager: Closed: replaced by #${one}, #${two}.`]);
  assert.equal(fake.issues.get(byBody)?.body, `Depends on #${child}\n\nDepends on #${one}, #${two}: they replace #${child}.\n`);
  assert.deepEqual(fake.issues.get(byLink)?.blockedBy, [child, one, two]);
  assert.equal(fake.issues.get(byLink)?.body, "");
});

// The split's writes on GitHub, in order: two tickets opened, #3's body, #4's two links, the comment, the closing, its comment.
const SPLIT_WRITES = ["issue create", "issue create", "issue edit 3", "POST repos/o/r/issues/4/dependencies/blocked_by", "POST repos/o/r/issues/4/dependencies/blocked_by", "issue comment 2", "issue close 2", "issue comment 2"];
const writeOf = (args: string[]) => (args[0] === "issue" && ["create", "edit", "comment", "close"].includes(args[1] ?? "") ? args.slice(0, args[1] === "create" ? 2 : 3).join(" ") : args.includes("POST") ? `POST ${args[3]}` : null);
for (let stop = 1; stop <= SPLIT_WRITES.length; stop++) {
  test(`a kitchen stopped before the split's write ${stop} of ${SPLIT_WRITES.length} (${SPLIT_WRITES[stop - 1]}) finishes it once restarted: no ticket twice, nothing started early (#4967, 2, 6)`, async () => {
    const { fake, child, byBody, byLink, kitchen, restart, replacements, startedEarly, lines } = childSplit();
    const seen: string[] = [];
    fake.stopAt((args) => writeOf(args) !== null && seen.push(writeOf(args) as string) === stop);
    await Promise.race([until(() => false, kitchen.turn, 20), fake.stopped]);
    assert.deepEqual(seen, SPLIT_WRITES.slice(0, stop), lines.join("\n"));
    const again = restart();
    await until(() => fake.issues.get(child)?.closed === true, again.turn, 20);
    await again.turn();
    const [one, two] = replacements().map((r) => r.number) as [number, number];
    assert.deepEqual(replacements().map((r) => r.title), ["Part one", "Part two"], lines.join("\n"));
    const split = fake.issues.get(child) as FakeIssue;
    assert.deepEqual([split.closed, split.reason], [true, "not planned"]);
    assert.deepEqual(split.comments.filter((body) => body.includes("they replace this ticket")), [`The kitchen's manager: split into #${one}, #${two}, children of #1: they replace this ticket, which closes.`]);
    // The closing's own comment is the one write a stop just before it loses: the comment above already names the replacements.
    assert.equal(split.comments.filter((body) => body.includes("Closed: replaced by")).length, stop === SPLIT_WRITES.length ? 0 : 1);
    assert.equal(fake.issues.get(byBody)?.body.split(`Depends on #${one}, #${two}`).length, 2);
    assert.deepEqual(fake.issues.get(byLink)?.blockedBy, [child, one, two]);
    assert.deepEqual(fake.branches, []);
    assert.deepEqual(startedEarly(), []);
  });
}

test("a lone ticket, and an epic with no parent, split as before: a branch epic/<n> from main, children of the ticket, which becomes an epic and stays open (#4967, 4)", async () => {
  for (const labels of [[], ["epic"]]) {
    const { root, clone, agent } = origin();
    const fake = fakeGh();
    fake.options.origin = join(root, "origin.git");
    const ticket = fake.add("Big work", [...labels, "prio:3"], "All of it.");
    const manager = splitter(root, agent, ticket);
    const lines: string[] = [];
    // One place for the manager to be called; none once the split is done, so no child is cooked.
    const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env: process.env, secrets: {} }), places: () => (fake.issues.size > 1 ? 0 : 1), riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
    await until(() => fake.issues.size === 3, kitchen.turn, 20);
    const split = fake.issues.get(ticket) as FakeIssue;
    const children = [...fake.issues.values()].filter((one) => one.number !== ticket);
    assert.deepEqual(children.map((one) => [one.title, one.body, one.labels]), [["Part one", `First half.\n\nEpic: #${ticket}`, ["fire", "prio:3"]], ["Part two", `Second half.\n\nEpic: #${ticket}`, ["fire", "prio:3"]]], lines.join("\n"));
    assert.deepEqual(fake.branches, [`refs/heads/epic/${ticket}`]);
    assert.equal(sh(join(root, "origin.git"), "rev-parse", `refs/heads/epic/${ticket}`), sh(join(root, "origin.git"), "rev-parse", "refs/heads/main"));
    assert.deepEqual([split.closed, split.labels.includes("epic"), split.comments], [false, true, [`The kitchen's manager: split into #${children[0]?.number}, #${children[1]?.number}.`]]);
  }
});

test("a nested epic split before #4967 keeps its branch: its child is merged on it, and its own pull request goes to main as before (#4967, 5)", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  const bare = join(root, "origin.git");
  fake.options.origin = bare;
  const top = fake.add("Top epic", ["epic"]);
  const nested = fake.add("Nested epic", ["epic"], `Epic: #${top}`);
  (fake.issues.get(top) as FakeIssue).comments.push(`The kitchen's manager: split into #${nested}.`);
  (fake.issues.get(nested) as FakeIssue).comments.push("The kitchen's manager: split into #3.");
  const child = fake.add("Child of the nested epic", ["fire"], `Epic: #${nested}`);
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${top}`);
  writeFileSync(join(seed, "nested.txt"), "nested work");
  sh(seed, "add", "nested.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "nested work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${nested}`);
  fake.options.epicBranches.push(top, nested);
  const heads = () => [top, nested].map((n) => sh(bare, "rev-parse", `refs/heads/epic/${n}`).trim());
  const [topHead] = heads();
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => fake.prs.some((pr) => pr.head === `epic/${nested}`), kitchen.turn, 20);
  assert.deepEqual(fake.prs.map((pr) => [pr.head, pr.base, pr.merged]), [[`cook/${child}-github`, `epic/${nested}`, true], [`epic/${nested}`, "main", false]], lines.join("\n"));
  assert.match(fake.prs[1]?.body ?? "", new RegExp(`## Children\n\n- #${child} — Child of the nested epic$`));
  assert.equal(heads()[0], topHead, "the parent epic's branch does not move");
  assert.ok(sh(bare, "ls-tree", "--name-only", `refs/heads/epic/${nested}`).includes("nested.txt"));
  assert.deepEqual([fake.issues.size, fake.branches, lines.some((line) => line.startsWith("manager called"))], [3, [], false]);
});

test("the kitchen stays under 1,000 lines", () => {
  const dir = join(import.meta.dirname, "../../src/kitchen");
  const lines = readdirSync(dir).reduce((sum, file) => sum + readFileSync(join(dir, file), "utf8").split("\n").length - 1, 0);
  assert.ok(lines < 1000, `${lines} lines`);
});

test("the worktree folder of a closed ticket stays, and so does the one of an open ticket (#4658, #4999)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const closed = fake.add("Closed by hand", []);
  const open = fake.add("Still open", ["parked"]);
  (fake.issues.get(closed) as FakeIssue).closed = true;
  const worktrees = join(root, "wt");
  for (const n of [closed, open]) sh(clone, "worktree", "add", "-q", "-b", `cook/${n}-github`, join(worktrees, `${n}-github`), "origin/main");
  const env = { ...process.env };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees, state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 0, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await kitchen.turn();
  assert.equal(existsSync(join(worktrees, `${closed}-github`)), true, lines.join("\n"));
  assert.equal(existsSync(join(worktrees, `${open}-github`)), true);
  assert.equal(sh(clone, "worktree", "list", "--porcelain").includes(`${closed}-github`), true);
});

// A cook that proves its ticket is already done commits nothing and ends on `DONE:`; the pass answers `verdict`.
async function alreadyDone(verdict: string, tries: string[] = []) {
  const { root, clone } = origin();
  const agent = join(root, "done.sh");
  writeFileSync(agent, `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *"Tu es un **cook**"*) printf '%s\\n' '{"type":"result","result":"Nothing to change.\\nDONE: the run 42 on main is green"}' ;;\n  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"${verdict}"}' ;;\nesac\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Make main green", ["fire", ...tries]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  return { fake, ticket, kitchen, until: (condition: () => boolean) => until(condition, kitchen.turn) };
}

test("a cook that proves its ticket is already done: the accepted proof closes it with no try counted, and no PR is opened (#4822)", async () => {
  const { fake, ticket, until: wait } = await alreadyDone("The proof holds.\\nVERDICT: merge");
  await wait(() => ticket.closed);
  assert.equal(ticket.closed, true, ticket.comments.join("\n"));
  assert.equal(fake.prs.length, 0);
  assert.ok(!ticket.labels.some((label) => label.startsWith("try:")), ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /DONE: the run 42 on main is green/);
});

test("a refused proof counts a try and sends the ticket back to a cook (#4822)", async () => {
  const { ticket, until: wait } = await alreadyDone("Run 42 is not on main.\\nVERDICT: refuse — run 42 is not a run of main, so nothing proves it is green");
  await wait(() => ticket.labels.includes("try:1"));
  assert.equal(ticket.closed, false);
  assert.ok(ticket.labels.includes("try:1"), ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /the proof that it is already done was refused: run 42 is not a run of main/);
  assert.match(ticket.comments.join("\n"), /^Sent back to a cook \(try 1\/3\): refused by the pass: /m);
});

// A project with no CI: its deliveries wait, and the project is told once (#4821). The ten minutes a CI has to start
// run from when the kitchen first saw a PR's head, never from when the PR opened (#4981): `clock` is the kitchen's time.
const noCiKitchen = (fake: ReturnType<typeof fakeGh>, root: string, clone: string, agent: string, clock = { t: Date.parse("2026-11-30T10:00:00Z") }, lines: string[] = []) => {
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  return openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock.t, log: (line) => lines.push(line) });
};
const noCiIssues = (fake: ReturnType<typeof fakeGh>) => [...fake.issues.values()].filter((i) => i.title.startsWith("Pull requests have no CI"));
const NO_CI_TITLE = "Pull requests have no CI: their deliveries wait";

test("two PRs with no check wait over several turns and a restart: no review, no merge, no try, a single issue in the project; a green check lets the pass judge", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  const first = fake.add("One", ["fire", "in-pass"]);
  fake.add("Two", ["fire", "in-pass"]);
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github", "HEAD:refs/heads/cook/2-github");
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true }, { number: 101, head: "cook/2-github", checks: "SUCCESS", merged: false, noCi: true });
  let kitchen = noCiKitchen(fake, root, clone, agent, clock);
  await kitchen.turn();
  clock.t += 11 * MINUTE;
  for (let i = 0; i < 2; i++) await kitchen.turn();
  kitchen = noCiKitchen(fake, root, clone, agent, clock);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  clock.t += 2 * 24 * 60 * MINUTE;
  kitchen = noCiKitchen(fake, root, clone, agent, clock);
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 1);
  assert.deepEqual(noCiIssues(fake)[0]?.labels, ["parked:chef"]);
  assert.equal(fake.prs.some((p) => p.merged), false);
  assert.deepEqual(fake.issues.get(first)?.labels, ["fire", "in-pass"]);
  assert.equal(fake.issues.get(first)?.closed, false);
  fake.prs[0]!.noCi = false;
  await until(() => fake.prs[0]?.merged === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true);
  assert.equal(fake.prs[1]?.merged, false);
});

test("an old PR whose new head has no check yet opens no issue for ten minutes from when its head was first seen, even after a restart (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  fake.add("One", ["fire", "in-pass"]);
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true });
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  clock.t += 9 * MINUTE;
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  // Its cook delivers again: a new head, ten new minutes.
  fake.prs[0]!.sha = "second";
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  clock.t += 9 * MINUTE;
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  assert.equal(noCiIssues(fake).length, 0);
  // Ten minutes after the kitchen first saw the head, kept across the restarts: the project has no CI.
  clock.t += 2 * MINUTE;
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  assert.equal(noCiIssues(fake).length, 1);
});

test("a conflicting PR with no check is never read as a project with no CI; once it stops conflicting it gets its ten minutes again (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true, conflicting: true });
  const kitchen = noCiKitchen(fake, root, clone, agent, clock);
  for (let i = 0; i < 3; i++, clock.t += 30 * MINUTE) await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  fake.prs[0]!.conflicting = false;
  await kitchen.turn();
  clock.t += 9 * MINUTE;
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  clock.t += 2 * MINUTE;
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 1);
});

// 30 November 2026, 10:54:37 UTC: #4907 is delivered again on PR 4956, opened 22 minutes before, whose new head has no
// check yet; the five other open PRs have theirs. The kitchen opened #4980, "Pull requests have no CI", for the chef.
test("the kitchen replays #4980: an older PR delivered again asks the chef nothing while its project's PRs have checks, and the wrong alert closes itself (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:54:27Z") };
  const lines: string[] = [];
  for (const n of [4951, 4952, 4953, 4954, 4955, 4956]) fake.prs.push({ number: n, head: `cook/${n - 49}-github`, checks: "SUCCESS", merged: false, running: n !== 4956 });
  const kitchen = noCiKitchen(fake, root, clone, agent, clock, lines);
  await kitchen.turn();
  clock.t += 10_000;
  Object.assign(fake.prs[5]!, { sha: "redelivered", noCi: true });
  await kitchen.turn();
  clock.t += 11 * MINUTE;
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  assert.deepEqual(lines.filter((line) => line.startsWith("PR #")), ["PR #4956 has no check ten minutes after its head was pushed, but PR #4951 had one: the project has a CI, the chef is not asked"]);
  // Once every other PR is merged, the memory of a recent check still holds, also after a restart.
  for (const pr of fake.prs.slice(0, 5)) pr.merged = true;
  for (let i = 0; i < 2; i++) await noCiKitchen(fake, root, clone, agent, clock, lines).turn();
  assert.equal(noCiIssues(fake).length, 0);
  // #4980 as the kitchen opened it, beside two it must leave alone: one the kitchen did not open, one someone answered.
  const alert = fake.add(NO_CI_TITLE, ["parked:chef"]);
  fake.issues.get(alert)!.author = "kitchen";
  const theirs = fake.add(NO_CI_TITLE, ["parked:chef"]);
  const answered = fake.add(NO_CI_TITLE, ["parked:chef"]);
  Object.assign(fake.issues.get(answered)!, { author: "kitchen", comments: ["We are adding one."] });
  await kitchen.turn();
  assert.equal(fake.issues.get(alert)?.closed, false, "no PR has a check: the alert is still true");
  fake.prs[5]!.noCi = false;
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(fake.issues.get(alert)?.closed, true);
  assert.deepEqual(fake.issues.get(alert)?.comments, ["Closed by the kitchen: PR #4956 has a check, so this project has a CI and this alert no longer holds."]);
  assert.ok(lines.includes(`#${alert} closed: PR #4956 has a check, this project has a CI`), lines.join("\n"));
  assert.equal(fake.issues.get(theirs)?.closed, false);
  assert.equal(fake.issues.get(answered)?.closed, false);
  assert.deepEqual(fake.issues.get(answered)?.comments, ["We are adding one."]);
});

// A delivery the kitchen cannot publish (#4880): the cook commits once and never again, the pass refuses.
const ONCE_AGENT = `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) git log --format=%s | grep -q "work" || { echo work > feature.txt; echo key > secret.txt; git add feature.txt secret.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; }; echo '{"type":"result","result":"Criterion 1: served, with a report long enough to be one"}' ;;
  *"Tu es le **pass**"*) echo '{"type":"result","result":"VERDICT: refuse — the pass refuses this delivery, for the test"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`;
function keptKitchen() {
  const { root, clone } = origin();
  const agent = join(root, "once.sh");
  writeFileSync(agent, ONCE_AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const launched: Kind[] = [];
  let pushes = 0;
  const git = gitCli(env, clone);
  // A restarted kitchen is a new one on the same state.
  const restart = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh,
    git: (cwd, args, input) => ((pushes += args[0] === "push" ? 1 : 0), git(cwd, args, input)),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { root, clone, fake, ticket: fake.issues.get(issue) as FakeIssue, lines, restart, cooks: () => launched.filter((kind) => kind === "cook").length, pushes: () => pushes };
}

test("a delivery whose push fails is kept with its report, then pushed by the kitchen after a restart, with no other cook (#4880, 1)", async () => {
  const k = keptKitchen();
  sh(k.clone, "remote", "set-url", "--push", "origin", join(k.root, "unreachable.git"));
  const kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.match(k.lines.join("\n"), /#1 not published \(attempt 1\/3\), retried without a cook — git push: /);
  assert.ok(k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
  sh(k.clone, "config", "--unset", "remote.origin.pushurl");
  await k.restart().turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.equal(k.fake.prs[0]?.body, "Closes #1\n\nCriterion 1: served, with a report long enough to be one\n");
  assert.ok(k.ticket.labels.includes("in-pass") && !k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
  assert.ok(!k.ticket.comments.some((comment) => comment.startsWith("Sent back")), k.ticket.comments.join("\n"));
});

test("a push that worked and a pull request that failed: the retry only opens the pull request (#4880, 2)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = 1;
  const kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 0);
  assert.equal(k.pushes(), 1);
  await kitchen.turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.equal(k.pushes(), 1, "the branch is not pushed again");
  assert.ok(sh(k.clone, "ls-remote", "origin", "refs/heads/cook/1-github").startsWith(sh(k.clone, "rev-parse", "cook/1-github").trim()));
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("a pull request opened although `gh pr create` failed is the one the retry uses: never a second one (#4880, 2)", async () => {
  const k = keptKitchen();
  k.fake.options.createdThenFails = 1;
  const kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 1);
  await kitchen.turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.match(k.fake.prs[0]?.body ?? "", /Criterion 1: served/);
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("a push only a cook can fix goes to a cook with the reason; coming back with no new commit, it is parked at the third failure (#4880, 3)", async () => {
  const k = keptKitchen();
  writeFileSync(join(k.root, "origin.git", "hooks", "pre-receive"), `#!/bin/sh\nwhile read old new ref; do\n  if git cat-file -e "$new:secret.txt" 2>/dev/null; then echo "secret.txt may not be pushed"; exit 1; fi\ndone\n`, { mode: 0o755 });
  const kitchen = k.restart();
  await until(() => k.ticket.labels.includes("parked"), kitchen.turn, 20);
  const sentBack = k.ticket.comments.filter((comment) => comment.startsWith("Sent back to a cook: its delivery could not be pushed, and only a cook can change that"));
  assert.equal(sentBack.length, 2, k.ticket.comments.join("\n"));
  assert.match(sentBack[0] ?? "", /\(attempt 1\/3\): git push: .*secret\.txt may not be pushed[\s\S]*pre-receive hook declined/);
  assert.match(sentBack[1] ?? "", /\(attempt 2\/3\)/);
  assert.equal(k.cooks(), 3);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(k.cooks(), 3);
  assert.ok(!k.ticket.labels.includes("parked:chef"), k.ticket.labels.join(","));
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: its delivery \(commit [0-9a-f]{40}\) could not be published 3 times in a row\.[\s\S]*secret\.txt may not be pushed/);
});

test("a `gh pr create` that always fails: one cook over ten turns and a restart, parked for the supervisor with the exact error, logged once; unparked, it is published with no cook (#4880, 4, 5, 6)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = Number.POSITIVE_INFINITY;
  let kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  for (let i = 0; i < 10; i++) {
    if (i === 5) kitchen = k.restart();
    await kitchen.turn();
  }
  assert.equal(k.cooks(), 1, k.lines.join("\n"));
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef") && !k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: its delivery \(commit [0-9a-f]{40}\) could not be published 3 times in a row\. It is kept: once unparked, the ticket publishes it again, with no cook\. The error:\n\n````\ngh pr create -R: failed to run git: fatal: Unable to read current working directory\n````$/);
  assert.deepEqual(k.lines.filter((line) => line.includes("parked")), ["#1 parked for the supervisor: its delivery could not be published 3 times — gh pr create -R: failed to run git: fatal: Unable to read current working directory"]);
  assert.equal(k.lines.filter((line) => line.includes("not published")).length, 2);
  k.fake.options.failCreates = 0;
  k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked");
  await kitchen.turn();
  assert.ok(k.lines.includes("#1 unparked: its kept delivery is published again, with no cook"), k.lines.join("\n"));
  assert.equal(k.fake.prs.length, 1);
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("an attempt that succeeds resets the count: the same commit fails again without being parked (#4880, 4)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = 2;
  const kitchen = k.restart();
  await until(() => k.lines.includes("#1 delivered"), kitchen.turn, 20);
  k.fake.options.failCreates = 1;
  await until(() => k.lines.filter((line) => line === "#1 delivered").length === 2, kitchen.turn, 20);
  assert.equal(k.lines.filter((line) => line === "#1 delivered").length, 2, k.lines.join("\n"));
  assert.equal(k.cooks(), 2, "the pass refused the first delivery: one more cook, which commits nothing new");
  assert.ok(!k.ticket.labels.includes("parked"), k.ticket.labels.join(","));
  assert.equal(k.fake.prs.length, 1);
});

// A red CI read against its base's (#4924): a real git origin, a clock, and a restart that is a new kitchen on the same state.
const failLog = (...tests: string[]) => `${tests.map((name) => `tests\tRun tests\t2026-11-30T10:00:00Z ✖ ${name} (1.5ms)`).join("\n")}\n`;
const MINUTE = 60_000;
function redKitchen(ticketFails: string[], baseFails: string[] | null) {
  const { root, clone, seed } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass"]);
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "FAILURE", merged: false, log: failLog(...ticketFails) });
  fake.options.base = baseFails === null ? [] : [{ name: "tests", conclusion: baseFails.length > 0 ? "failure" : "success", status: "completed", log: failLog(...baseFails) }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const launched: Kind[] = [];
  const clock = { t: 1_000_000 };
  const restart = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind) => { launched.push(kind); throw new Error("no agent is launched"); },
    places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock.t, log: () => {},
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  return { fake, seed, clone, clock, ticket, launched, restart, kitchen: restart(), tried: () => ticket.labels.filter((label) => label.startsWith("try:")), sentBack: () => ticket.comments.filter((comment) => comment.startsWith("Sent back")) };
}

test("a red CI whose failing tests all fail on the base too loses no try, sends no cook, says so and names the tests; a restart does not say it again (#4924)", async () => {
  const k = redKitchen(["a test", "b test"], ["a test", "b test", "c test"]);
  await k.kitchen.turn();
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual(k.launched, []);
  assert.equal(k.ticket.comments.length, 1, k.ticket.comments.join("\n"));
  assert.match(k.ticket.comments[0] as string, /^The CI is red, but every failing test also fails on main: a test, b test\. No try is counted/);
});

test("parts cancelled by fail-fast are no failure, on the base or on the ticket: the base is read and the ticket's job names are no tests (#4935)", async () => {
  const parts = ["tests (2/3)", "tests (3/3)"];
  const k = redKitchen(["a test"], ["a test"]);
  (k.fake.prs[0] as FakePr).cancelled = parts;
  k.fake.options.base = [{ name: "tests (1/3)", conclusion: "failure", status: "completed", log: failLog("a test") }, ...parts.map((name) => ({ name, conclusion: "cancelled", status: "completed", log: "" }))];
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual(k.launched, []);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on main: a test\. /);
  assert.doesNotMatch(k.ticket.comments.join("\n"), /tests \(/);
  // With a test of its own, only that one is sent back.
  const j = redKitchen(["a test", "mine"], ["a test"]);
  (j.fake.prs[0] as FakePr).cancelled = parts;
  j.fake.options.base = k.fake.options.base;
  await j.kitchen.turn();
  assert.equal(j.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: mine");
});

test("a red CI with one test failing only on the ticket goes back to a cook, and the message names only that test (#4924)", async () => {
  const k = redKitchen(["a test", "mine"], ["a test"]);
  await k.kitchen.turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: mine");
});

test("a base result missing or unfinished is waited for, then compared when it arrives (#4924)", async () => {
  const k = redKitchen(["a test"], null);
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.fake.options.base = [{ name: "tests", conclusion: "", status: "in_progress", log: "" }];
  k.clock.t += 5 * MINUTE;
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.fake.options.base = [{ name: "tests", conclusion: "failure", status: "completed", log: failLog("a test") }];
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on main: a test/);
  assert.deepEqual(k.launched, []);
});

test("a base result missing for 15 minutes is no longer waited for, restart or not: the ticket goes back to a cook as before (#4924)", async () => {
  const k = redKitchen(["a test"], null);
  await k.kitchen.turn();
  k.clock.t += 14 * MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  k.clock.t += MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.match(k.sentBack()[0] ?? "", /^Sent back to a cook \(try 1\/3\): the CI is red: tests/);
});

test("once the base is green, a waiting ticket takes it in and its CI runs again, with no try (#4924)", async () => {
  const k = redKitchen(["a test"], ["a test"]);
  await k.kitchen.turn();
  assert.match(k.ticket.comments.join("\n"), /waits for main to be repaired/);
  writeFileSync(join(k.seed, "fix.txt"), "fixed");
  sh(k.seed, "add", "fix.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "fix the base");
  sh(k.seed, "push", "-q", "origin", "HEAD:main");
  k.fake.options.base = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  await k.restart().turn();
  // The branch moved, so its CI runs again.
  k.fake.prs[0]!.running = true;
  const origin = join(k.clone, "..", "origin.git");
  assert.equal(sh(origin, "merge-base", "--is-ancestor", "refs/heads/main", "refs/heads/cook/1-github") === "", true);
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual([k.launched, k.sentBack()], [[], []]);
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.sentBack()], [["in-pass"], []]);
});

// 1 December 2026 (#5088): #5083 was delivered three times with the same commit, 2e31f21, whose CI ran once and failed on
// the duration guard. The job's log could not be read (Forbidden): its annotations, as GitHub gave them, are the cause.
const GUARD = "✖ garde de durée (#2129) : aucun test ne dure plus de 2 s\n  - test/kitchen/kitchen.test.ts : le test « a pass that ends while the CI's workflow still runs does not merge: the PR waits for the next pass, once the workflow is over (#4589) » dure 12733 ms, la limite est 2000 ms\n";
const PASSED = Array.from({ length: 30 }, (_, i) => `✔ a repair test that passed ${i} (183.961602ms)\nwarning: You appear to have cloned an empty repository.`).join("\n");
const NOTES_5083 = [
  { path: ".github", start_line: 2, annotation_level: "warning", message: "Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24: actions/checkout@v4, actions/setup-node@v4." },
  { path: ".github", start_line: 491, annotation_level: "failure", message: "Process completed with exit code 1." },
  { path: ".github", start_line: 450, annotation_level: "failure", message: `${PASSED}\nℹ tests 349\nℹ pass 349\nℹ fail 0\nℹ duration_ms 63561.503912\n\n${GUARD}` },
];
function replay5083() {
  const k = redKitchen([], []);
  const pr = k.fake.prs[0] as FakePr;
  Object.assign(pr, { sha: "2e31f21e80414cd27ac94f4e0dddc2dc4635e913", notes: NOTES_5083 });
  // Its cook delivers the same commit again: the ticket is back in pass, its pull request's head has not moved.
  const deliverAgain = () => void (k.ticket.labels = ["in-pass", ...k.tried()]);
  return { ...k, pr, deliverAgain };
}
const hasGuardLines = (text: string) => /✖ garde de durée \(#2129\)/.test(text) && /le test « a pass that ends while the CI's workflow still runs .* » dure 12733 ms, la limite est 2000 ms/.test(text);

test("#5083 replayed: one failed CI on one commit, delivered again, counts one try, runs its failed jobs once more, then parks for the supervisor with the cause (#5088)", async () => {
  const k = replay5083();
  await k.kitchen.turn();
  // The first delivery: one try, and the cook reads the duration guard's lines, the slow test and the limit, not the warning.
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack().length, 1);
  assert.ok(hasGuardLines(k.sentBack()[0] as string), k.sentBack().join("\n"));
  assert.doesNotMatch(k.sentBack()[0] as string, /Node\.js 20 is deprecated/);
  // The second delivery, same commit: no new try, no cook, its failed jobs run again once.
  k.deliverAgain();
  await k.restart().turn();
  assert.deepEqual([k.tried(), k.sentBack().length, k.ticket.labels.includes("in-pass")], [["try:1"], 1, true]);
  assert.deepEqual(k.fake.options.reruns, ["7 --failed -R o/r"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Delivered again with the same commit 2e31f21, whose CI already failed and counted one try: no try is counted/);
  // A turn that still reads the old attempt waits for the new one.
  await k.restart().turn();
  assert.deepEqual([k.ticket.labels, k.fake.options.reruns.length, k.ticket.comments.length], [["in-pass", "try:1"], 1, 2]);
  // The jobs run again fail again: parked for the supervisor, never the chef, with the cause; still one try.
  k.pr.job = 500;
  await k.restart().turn();
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef") && !k.ticket.labels.includes("in-pass"), k.ticket.labels.join());
  assert.deepEqual([k.tried(), k.sentBack().length, k.fake.options.reruns.length, k.launched], [["try:1"], 1, 1, []]);
  const parked = k.ticket.comments.at(-1) ?? "";
  assert.match(parked, /^Parked for the supervisor: commit 2e31f21 was delivered again unchanged after its CI failed, and its failed jobs failed again when run once more\./);
  assert.ok(hasGuardLines(parked), parked);
});

test("a commit delivered again whose failed jobs pass when run once more is judged by the pass, with no try counted; a new commit counts its own try (#5088)", async () => {
  const k = replay5083();
  await k.kitchen.turn();
  k.deliverAgain();
  await k.kitchen.turn();
  Object.assign(k.pr, { job: 500, checks: "SUCCESS" });
  await k.kitchen.turn();
  assert.deepEqual([k.tried(), k.launched], [["try:1"], ["pass"]]);
  // Its cook then pushes a new commit, still red: that one counts.
  Object.assign(k.pr, { sha: "3f42a00", checks: "FAILURE" });
  k.deliverAgain();
  await k.restart().turn();
  assert.deepEqual([k.tried(), k.sentBack().length, k.fake.options.reruns.length], [["try:2"], 2, 1]);
});

test("a commit delivered again whose failed jobs cannot run again is parked for the supervisor with the reason, never the chef (#5088)", async () => {
  const k = replay5083();
  k.fake.options.failReruns = true;
  await k.kitchen.turn();
  k.deliverAgain();
  await k.kitchen.turn();
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef"), k.ticket.labels.join());
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: commit 2e31f21 .* its failed jobs could not run again \(.*HTTP 403/);
});

// 30 November 2026 (#4925): a failure gets onto an epic's branch, and two of its tickets are delivered with a CI that has only that failure.
// `fresh`: each turn is a new kitchen on the same state, as after a restart.
async function replay30November(fresh: boolean) {
  const { root, clone, agent, seed } = origin();
  const bare = join(root, "origin.git");
  const fake = fakeGh();
  fake.options.origin = bare;
  const epic = fake.add("Big thing", ["epic", "prio:2"]);
  const [a, b] = [fake.add("First", ["in-pass"], `Epic: #${epic}`), fake.add("Second", ["in-pass"], `Epic: #${epic}`)];
  (fake.issues.get(epic) as FakeIssue).comments.push(`Split by the manager into #${a}, #${b}.`);
  const commit = (message: string, file: string) => {
    writeFileSync(join(seed, file), message);
    sh(seed, "add", file);
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", message);
  };
  sh(seed, "checkout", "-q", "-b", `epic/${epic}`);
  commit("epic work", "feature.txt");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  for (const [i, n] of [a, b].entries()) {
    sh(seed, "checkout", "-q", "-B", `cook/${n}-github`, `epic/${epic}`);
    commit(`work ${n}`, `work-${n}.txt`);
    sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
    fake.prs.push({ number: 100 + i, head: `cook/${n}-github`, checks: "FAILURE", merged: false, base: `epic/${epic}`, log: failLog("the failure that is on the branch") });
  }
  // The branch is red with that one failure, and main is green.
  const head = (branch: string) => sh(bare, "rev-parse", `refs/heads/${branch}`).trim();
  fake.options.results.set("main", { sha: head("main"), conclusion: "success" });
  fake.options.results.set(`epic/${epic}`, { sha: head(`epic/${epic}`), conclusion: "failure" });
  fake.options.epicRuns = [{ name: "tests", conclusion: "failure", status: "completed", log: failLog("the failure that is on the branch") }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], launched: Kind[] = [];
  let places = 0;
  const open = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: agent, args: [], input, cwd, env, secrets: {} }), places: () => places, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  let kitchen = open();
  const turn = async () => void (await (fresh ? (kitchen = open()) : kitchen).turn());
  const tickets = () => [a, b].map((n) => fake.issues.get(n) as FakeIssue);
  const repairs = () => [...fake.issues.values()].filter((one) => one.title.includes("repair the red branch"));
  const tries = () => tickets().flatMap((one) => one.labels.filter((label) => label.startsWith("try:")));
  const out = () => lines.join("\n");

  for (let i = 0; i < 3; i++) await turn();
  const waiting = { repairs: repairs().map((one) => [one.labels, one.body.startsWith(`Epic: #${epic}\n`)]), tries: tries(), launched: [...launched], parked: tickets().flatMap((one) => one.labels.filter((label) => label !== "in-pass")) };

  // The repair is merged on the branch, and the branch is green.
  sh(seed, "checkout", "-q", `epic/${epic}`);
  commit("the repair", "repair.txt");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  (repairs()[0] as FakeIssue).closed = true;
  fake.options.results.set(`epic/${epic}`, { sha: head(`epic/${epic}`), conclusion: "success" });
  fake.options.epicRuns = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  await turn();
  const tookIn = [a, b].map((n) => sh(bare, "merge-base", "--is-ancestor", `refs/heads/epic/${epic}`, `refs/heads/cook/${n}-github`) === "");
  // Their CI runs again on the new heads, and is green.
  for (const pr of fake.prs) pr.running = true;
  await turn();
  for (const pr of fake.prs) Object.assign(pr, { running: false, checks: "SUCCESS" });
  places = 2;
  // The children's pull requests: once both are merged, the epic's own one opens on main.
  const children = () => fake.prs.filter((pr) => pr.base === `epic/${epic}`);
  await until(() => children().every((pr) => pr.merged), turn);
  return { waiting, tookIn, tries: tries(), repairs: repairs(), cooks: launched.filter((kind) => kind === "cook").length, merged: children().map((pr) => pr.merged), tickets: tickets(), out };
}

for (const fresh of [false, true]) {
  test(`${fresh ? "a restarted kitchen, at each turn" : "the kitchen"} replays 30 November: a failure on the epic branch costs its two tickets no try, one repair ticket opens, and once repaired both merge (#4925)`, async () => {
    const r = await replay30November(fresh);
    // 1, 2: two red tickets whose CI has only the branch's failure: no try, no cook, one repair at prio:0 as a child of the epic.
    assert.deepEqual(r.waiting.tries, [], r.out());
    assert.deepEqual(r.waiting.parked, [], r.out());
    assert.deepEqual(r.waiting.launched, [], r.out());
    assert.deepEqual(r.waiting.repairs, [[["fire", "prio:0"], true]], r.out());
    // 3: the repair merged and the branch green, both take it in, their CI runs again, both merge, still with no try.
    assert.deepEqual(r.tookIn, [true, true], r.out());
    assert.deepEqual(r.merged, [true, true], r.out());
    assert.deepEqual(r.tries, [], r.out());
    assert.equal(r.repairs.length, 1, r.out());
    assert.equal(r.cooks, 0, r.out());
  });
}

// A cook whose worktree's `.git/worktrees/<name>` entry is gone: git cannot read the folder, which says nothing about the work (#5000).
// The kitchen repairs such a folder from the local branch (#5001) and delivers it: see the next test. Here git still fails on a healthy
// folder (the 2nd `status` of the ticket, after the one that finds it readable, run for real outside any repository, so git's own message): that is not "nothing delivered" either.
test("a git error when a cook ends parks the ticket: no try, no new cook, the commit stays on its branch", async () => {
  const { root, clone } = origin();
  const broken = join(root, "broken.sh");
  writeFileSync(broken, `#!/bin/sh
cat >/dev/null
echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"
echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}'
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const real = gitCli(env, clone);
  let statuses = 0;
  const git: Git = (cwd, args, input) => (args[0] === "status" && cwd.startsWith(join(root, "wt")) && ++statuses === 2 ? real(root, args, input) : real(cwd, args, input));
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git, launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: broken, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => fake.issues.get(issue)?.labels.includes("parked") === true, kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.deepEqual(ticket.labels.filter((label) => label !== "fire"), ["parked"], lines.join("\n"));
  assert.match(ticket.comments.join("\n"), /cannot be read by git.*does not belong to the clone/s);
  assert.equal(lines.filter((line) => line.endsWith("taken")).length, 1, "no second cook");
  assert.equal(lines.some((line) => /sent back|delivered$/.test(line)), false, lines.join("\n"));
  assert.match(sh(clone, "log", "--format=%s", "cook/1-github"), /#1 — work/);
  assert.equal(readdirSync(join(root, "wt")).length, 1, "the folder is kept");
});

// A cook whose worktree's `.git/worktrees/<name>` entry is gone: git cannot read the folder, which says nothing about the work (#5000).
// It is repaired from the local branch and delivered, never read as "nothing delivered": no try for the cook, the commit stays on its branch.
test("a worktree whose git entry is gone is repaired and delivered, not read as nothing delivered: the commit stays on its branch", async () => {
  const { root, clone } = origin();
  const broken = join(root, "broken.sh");
  writeFileSync(broken, `#!/bin/sh
cat >/dev/null
echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"
rm -rf "$(git rev-parse --git-dir)"
echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}'
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const real = gitCli(env, clone);
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: real, launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: broken, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => lines.some((line) => /in review/.test(line)), kitchen.turn);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.equal(lines.some((line) => /repaired from the local cook\/1-github/.test(line)), true, lines.join("\n"));
  assert.equal(lines.some((line) => /delivered nothing|sent back/.test(line)), false, lines.join("\n"));
  assert.equal(ticket.labels.some((label) => label.startsWith("try:")), false, lines.join("\n"));
  assert.match(sh(clone, "log", "--format=%s", "cook/1-github"), /#1 — work/);
});

// The worktree of a cook sits inside the clone and its git entry is gone: git reads the folder as the clone itself, on `main`, with nothing ahead.
// That is not "the cook delivered nothing" (#5002): no try is counted, and the unpublished commit is repaired and delivered.
test("a broken worktree inside the clone, read as the clone, is repaired and delivered: its refusal counts no try (#5002)", async () => {
  const { root, clone } = origin();
  writeFileSync(join(clone, ".git", "info", "exclude"), ".wt\n");
  const broken = join(root, "broken.sh");
  writeFileSync(broken, `#!/bin/sh
cat >/dev/null
echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"
rm -rf "$(git rev-parse --git-dir)" .git
echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}'
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(clone, ".wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: broken, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => lines.some((line) => /in review/.test(line)), kitchen.turn);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.equal(lines.some((line) => /delivered nothing|sent back/.test(line)), false, lines.join("\n"));
  assert.equal(ticket.labels.some((label) => label.startsWith("try:")), false, lines.join("\n"));
  assert.match(sh(clone, "log", "--format=%s", "cook/1-github"), /#1 — work/);
});

// Should the worktree still look sound when the cook ends (here: git's first answer on the folder lies once), a "delivered nothing" on a folder that is broken
// with unpublished work on its branch is sent back with no try counted (#5002).
test("a refusal 'the cook delivered nothing' from a broken worktree with unpublished work counts no try (#5002)", async () => {
  const { root, clone } = origin();
  writeFileSync(join(clone, ".git", "info", "exclude"), ".wt\n");
  const broken = join(root, "broken.sh");
  writeFileSync(broken, `#!/bin/sh
cat >/dev/null
echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"
rm -rf "$(git rev-parse --git-dir)" .git
echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}'
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const real = gitCli(env, clone);
  let lied = false;
  // The guard refuses a folder whose git entry is gone, so git's lie is told in its place: the folder reads as the clone, nothing ahead.
  const gone = (cwd: string) => cwd.startsWith(join(clone, ".wt")) && !existsSync(join(cwd, ".git"));
  const git: Git = async (cwd, args, input) => {
    if (gone(cwd) && args[0] === "status") return "";
    if (gone(cwd) && args[0] === "rev-list") return "0\n";
    if (gone(cwd) && args[0] === "rev-parse" && args[1] === "--show-toplevel" && !lied) { lied = true; return cwd; }
    return real(cwd, args, input);
  };
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(clone, ".wt"), state: join(root, "state"), gh: fake.gh, git, launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: broken, args: [], input, cwd, env, secrets: {} }), places: () => 1, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => lines.some((line) => /sent back/.test(line)), kitchen.turn);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.match(lines.join("\n"), /#1 sent back — the cook delivered nothing/);
  assert.equal(ticket.labels.some((label) => label.startsWith("try:")), false, ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /^Sent back to a cook: the cook delivered nothing/);
  assert.match(sh(clone, "log", "--format=%s", "cook/1-github"), /#1 — work/);
});
