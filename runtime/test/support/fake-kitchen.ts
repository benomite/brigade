// The fake of the kitchen's tests: a real git origin, a fake `gh` that holds issues and pull requests in memory, and a fake agent.
// Shared by the kitchen*.test.ts files and design/circuit.test.ts.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Gh } from "../../src/code-host/github/gh.ts";

import type { Kind } from "../../src/kitchen/runs.ts";

export type FakeIssue = { number: number; title: string; body: string; labels: string[]; comments: string[]; closed: boolean; author?: string; blockedBy?: number[]; reason?: string; saidAt?: string; closedAt?: string };
export type FakePr = { additions?: number; deletions?: number; number: number; head: string; checks: "SUCCESS" | "FAILURE"; merged: boolean; base?: string; running?: boolean; conflicting?: boolean; log?: string; body?: string; noCi?: boolean; completedAt?: string; mergedHead?: string; sha?: string; cancelled?: string[]; closed?: string; job?: number; notes?: Array<{ path: string; start_line: number; annotation_level: string; message: string }> };

export function fakeGh() {
  const issues = new Map<number, FakeIssue>();
  const prs: FakePr[] = [];
  // The branches made by `createBranch`, as `refs/heads/<name>` (#4967).
  const branches: string[] = [];
  let next = 1;
  // `origin`: the bare repository a merge's head is checked against, as GitHub does with `--match-head-commit`.
  // `failCreates`: the next `gh pr create` calls that fail; `createdThenFails`: the next ones that open the PR, then fail.
  // `base`: the check-runs of the base's head (none: its result is missing), each with its job's log.
  const options = { closesTicketAtOnceOnMerge: true, headRuns: [] as unknown[], base: [{ name: "tests", conclusion: "success", status: "completed", log: "" }], files: ["feature.txt"], failMerges: 0, lossyEdits: false, epicBranches: [] as number[], origin: "", failCreates: 0, createdThenFails: 0, epicBranchOfRun8: "", results: new Map<string, { sha: string; conclusion: string; test?: string }>(), epicRuns: [] as Array<{ name: string; conclusion: string; status: string; log: string }>, reruns: [] as string[], failReruns: false, failWhen: null as null | ((args: string[]) => boolean) };
  // What GitHub reports as a PR's head: the tip of its branch in the origin when there is one, else a made-up one.
  const tipOf = (p: FakePr) => {
    if (p.sha !== undefined) return p.sha;
    try { return sh(options.origin || lastOrigin, "rev-parse", `refs/heads/${p.head}`).trim(); } catch { return `sha${p.number}`; }
  };
  // A kitchen stopped in the middle of a turn: the first call `stopAt` names never returns.
  let stopAt: ((args: string[], input?: string) => boolean) | null = null;
  let stop = () => {};
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  const gh: Gh = async (args, input) => {
    const flag = (name: string) => args[args.indexOf(name) + 1] ?? "";
    if (options.failWhen?.(args) === true) {
      options.failWhen = null;
      throw new Error("gh: HTTP 502");
    }
    if (stopAt?.(args, input) === true) {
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
      return JSON.stringify({ head: { sha: `sha${args[1]?.split("/").pop()}`, ref: pr?.head, repo: { full_name: "o/r" } }, body: pr?.body ?? "", additions: pr?.additions ?? 1, deletions: pr?.deletions ?? 0, author_association: "OWNER", user: { login: "chef" } });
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
    // Every run of a head commit, whatever its branch (#5484): `headRuns`, as the stuck-CI watch reads them.
    if (args[0] === "api" && args[1]?.includes("/actions/runs?head_sha=")) return JSON.stringify({ workflow_runs: options.headRuns });
    // The runs of a branch's head commit (#4923): the result set for that very commit, none for any other.
    if (args[0] === "api" && args[1]?.includes("/actions/runs?branch=") && args[1].includes("head_sha=")) {
      const [, branch = "", sha = ""] = /branch=([^&]+)&head_sha=(\w+)/.exec(args[1]) ?? [];
      const one = options.results.get(`${branch}@${sha}`) ?? options.results.get(branch);
      return JSON.stringify({ workflow_runs: one?.sha === sha ? [{ id: one.test === undefined ? 7 : branch === "main" ? 9 : (options.epicBranchOfRun8 = branch, 8), workflow_id: 1, name: "tests", status: "completed", conclusion: one.conclusion }] : [] });
    }
    // A result with its own `test` (#5879): run 8 is the epic branch's, run 9 main's; one job whose log names only that failing test.
    if (args[0] === "api" && /^repos\/o\/r\/actions\/runs\/[89]\/jobs/.test(args[1] ?? "")) return JSON.stringify({ jobs: [{ id: args[1]?.includes("runs/8/") ? 91 : 92, name: "tests runtime (1/3)", conclusion: "failure" }] });
    if (args[0] === "run" && (args[3] === "91" || args[3] === "92")) return `tests runtime\tRun\t2026-12-01T10:40:23Z ✖ ${options.results.get(args[3] === "91" ? options.epicBranchOfRun8 : "main")?.test} (3.2ms)\n`;
    if (args[0] === "api" && args[1] === "repos/o/r/actions/runs/7/jobs?per_page=100") return JSON.stringify({ jobs: [{ id: 99, name: "tests runtime (1/3)", conclusion: "failure" }, { id: 98, name: "gates", conclusion: "success" }] });
    if (args[0] === "run" && args[3] === "99") return "tests runtime\tRun\tnot ok 1 - the epic's own test\ntests runtime\tRun\tok 2 - fine\ntests runtime\tRun\t2026-12-01T10:40:23Z ✖ garde de durée (#2129) : aucun test ne dure plus de 2 s\ntests runtime\tRun\t2026-12-01T10:40:23Z   - test/z.test.ts : le test « slow » dure 3010 ms, la limite est 2000 ms\n";
    if (args[0] === "run" && args[1] === "view") {
      const pr = prs.find((p) => String(p.job ?? p.number) === args[3]) as FakePr;
      if (pr.notes !== undefined) throw new Error('failed to get run log: Get "https://productionresultssa12.blob.core.windows.net/…": Forbidden');
      return pr.log ?? "";
    }
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/actions/runs?branch=main")) return JSON.stringify({ workflow_runs: [{ workflow_id: 1, name: "tests", event: "workflow_dispatch", conclusion: "failure", updated_at: "2026-11-27T12:00:00Z" }] });
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/commits?sha=main")) return JSON.stringify([{ commit: { committer: { date: "2026-11-27T11:00:00Z" } } }]);
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/pulls?state=closed&base=")) return JSON.stringify(prs.filter((p) => p.merged && p.base === args[1]?.split("&base=")[1]?.split("&")[0]).map((p) => ({ number: p.number, created_at: "2026-11-29T10:00:00Z", merged_at: "2026-11-29T11:00:00Z", head: { ref: p.head } })));
    if (args[0] === "api" && args[1] === "repos/o/r" && args.includes(".private")) return "false";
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
              nodes: [...issues.values()].filter((i) => !i.closed).map((i) => ({ number: i.number, title: i.title, body: i.body, author: { login: i.author ?? "chef" }, authorAssociation: "OWNER", labels: { nodes: i.labels.map((name) => ({ name })) }, blockedBy: { nodes: (i.blockedBy ?? []).map((number) => ({ number, state: issues.get(number)?.closed ? "CLOSED" : "OPEN" })) }, comments: { totalCount: i.comments.length, nodes: i.comments.slice(-5).map((body, at, last) => ({ body, ...(at === last.length - 1 && i.saidAt !== undefined ? { createdAt: i.saidAt } : {}) })) } })), // `comments(last: 5)`, as the real query
            },
            pullRequests: {
              nodes: prs.filter((p) => !p.merged && p.closed === undefined).map((p) => ({ number: p.number, headRefName: p.head, headRefOid: p.sha ?? tipOf(p), mergeable: p.conflicting === true ? "CONFLICTING" : "MERGEABLE", commits: { nodes: [{ commit: { checkSuites: { nodes: p.noCi === true ? [] : [{ status: p.running === true ? "IN_PROGRESS" : "COMPLETED", app: { slug: "github-actions" } }, { status: "QUEUED", app: { slug: "claude" } }] }, statusCheckRollup: p.noCi === true ? null : { state: p.checks, contexts: { nodes: [{ __typename: "CheckRun", name: "tests", status: p.running === true ? "IN_PROGRESS" : "COMPLETED", conclusion: p.running === true ? null : p.checks, completedAt: p.running === true ? null : p.completedAt }] } } } }] } })),
            },
          },
        },
      });
    }
    const n = Number(args[2]);
    // The issues that carry a label, closed ones too with `--state all` (the kitchen's defects, #6275); an epic's children, closed ones with how they closed (`openFinishedEpics`).
    if (args[0] === "issue" && args[1] === "list" && args.includes("--label")) return JSON.stringify([...issues.values()].filter((i) => i.labels.includes(flag("--label")) && (!i.closed || flag("--state") === "all")).map((i) => ({ number: i.number, title: i.title, state: i.closed ? "CLOSED" : "OPEN", closedAt: i.closed ? (i.closedAt ?? null) : null, closedByPullRequestsReferences: [] })));
    if (args[0] === "issue" && args[1] === "reopen") return void ((issues.get(n) as FakeIssue).closed = false), "";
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
      if (prs.some((p) => !p.merged && p.closed === undefined && p.head === flag("--head"))) throw new Error("a pull request already exists");
      prs.push({ number: 100 + prs.length, head: flag("--head"), checks: "SUCCESS", merged: false, base: flag("--base"), body: input ?? "" });
      if (options.createdThenFails > 0) {
        options.createdThenFails -= 1;
        throw new Error("gh pr create: context deadline exceeded");
      }
      return "";
    }
    if (args[0] === "pr" && args[1] === "edit") {
      if (!options.lossyEdits) (prs.find((p) => !p.merged && p.closed === undefined && (p.head === args[2] || String(p.number) === args[2])) as FakePr).body = input ?? "";
      return "";
    }
    if (args[0] === "pr" && args[1] === "view") return JSON.stringify({ files: options.files.map((path) => ({ path })), body: prs.find((p) => p.number === n || p.head === args[2])?.body ?? "", state: prs.find((p) => p.number === n)?.merged ? "MERGED" : "OPEN" });
    if (args[0] === "pr" && (args[1] === "close" || args[1] === "reopen")) return void ((prs.find((p) => p.number === n) as FakePr).closed = args[1] === "close" ? flag("--comment") : undefined), "";
    if (args[0] === "pr" && args[1] === "merge") {
      if (options.failMerges > 0) {
        options.failMerges -= 1;
        throw new Error("gh pr merge: the head branch is not up to date with the base branch");
      }
      const pr = prs.find((p) => p.number === n) as FakePr;
      if (options.origin !== "" && flag("--match-head-commit") !== sh(options.origin, "rev-parse", `refs/heads/${pr.head}`).trim()) throw new Error("gh pr merge: Head branch was modified. Review and try the merge again.");
      pr.merged = true;
      pr.mergedHead = flag("--match-head-commit");
      // GitHub closes `Closes #N` only on the default branch: a child merged into an epic branch stays open.
      if (pr.base === "main" && options.closesTicketAtOnceOnMerge) (issues.get(Number(/^(?:cook\/(\d+)|epic\/(\d+))$/.exec(pr.head)?.slice(1).find(Boolean))) as FakeIssue).closed = true;
      return "";
    }
    if (args[0] === "label") return "";
    throw new Error(`fake gh: ${args.join(" ")}`);
  };
  return { gh, issues, prs, options, branches, stopped, stopAt: (when: (args: string[], input?: string) => boolean) => void (stopAt = when), add: (title: string, labels: string[], body = "") => {
    const number = next++;
    issues.set(number, { number, title, body, labels, comments: [], closed: false });
    return number;
  } };
}

export const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { stdio: "pipe" }).toString();

// The fake agent: a cook commits a file; the pass approves; the manager calibrates.
export const AGENT = `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}' ;;
  *"rédacteur de scénarios"*) printf '%s\\n' '{"type":"result","result":"## scenario\\nCritère : the ticket"}' ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`;

// The latest project made by `origin()`: a fake GitHub with no `options.origin` still reports the real tip of the PR's branch there.
let lastOrigin = "";
export function origin() {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const bare = join(root, "origin.git");
  lastOrigin = bare;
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

// Runs the kitchen's turns until `condition` holds. A condition still false after TURNS turns throws, naming it: giving up
// silently left the test reading a state that never came (#5253). A many-turn test passes a short `pauseMs` (the 2 s guard).
export const TURNS = 100;
export async function turnsUntil(condition: () => boolean, turn: () => Promise<void>, pauseMs = 100) {
  for (let i = 0; i < TURNS && !condition(); i++) {
    await turn();
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  if (!condition()) throw new Error(`turnsUntil: still false after ${TURNS} turns: ${condition.toString()}. Assert why the kitchen did not get there (its log, the fake GitHub's writes) instead of waiting longer.`);
}
