// A cook sent back for a red CI gets each failed job's whole log as a file beside its folder, whatever the project's language,
// test tool or code host: the kitchen never chooses lines by what they say (#6330).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { boundedLog, ciLogFiles, ciLogsOf, ciLogPaths, ciLogsDir, LOG_LIMIT } from "../src/ci/ci-logs.ts";
import { redAgainstBase } from "../src/ci/red-against-base.ts";
import { ciTries } from "../src/ci/ci-tries.ts";
import { RERUN_BACKOFF_MS, RUNNER_WAIT_SAID_MS } from "../src/ci/runner-wait.ts";
import type { Gestures, Issue, PullRequest } from "../src/kitchen/index.ts";
import { gitlabCi } from "../src/code-host/gitlab/checks.ts";
import { gestures } from "../src/code-host/registry.ts";
import { gitlabApi } from "../src/code-host/gitlab/api.ts";

const worktree = () => { const root = mkdtempSync(join(tmpdir(), "ci-logs-")), wt = join(root, "1"); mkdirSync(wt); return wt; };
const filler = (n: number, what: string) => Array.from({ length: n }, (_, i) => `${what} ${i}`);

// A Godot project on GitHub: GUT's failing test sits in the middle of a long log, far from any tail.
test("GitHub, a Godot project tested by GUT: the failing test, deep in the log, is in the file the cook gets, with the job's steps (#6330)", async () => {
  const stamp = (step: string) => (text: string) => `gates\t${step}\t2026-12-24T09:00:00.0000000Z ${text}`;
  const log = [...filler(300, "Set up").map(stamp("Set up job")), ...[...filler(2000, "passed test_ok"), "* test_shield_blocks", "    [Failed]:  [1] expected 3 to equal 5", ...filler(3000, "passed test_more"), "Failures: 1"].map(stamp("Run GUT"))].join("\n");
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/6319")) return JSON.stringify({ head: { sha: "15d1c9a" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "gates", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/77" }] });
    if (path.includes("actions/jobs/77")) return JSON.stringify({ steps: [{ name: "Set up job", conclusion: "success" }, { name: "Run GUT", conclusion: "failure" }] });
    if (path === "run view --job 77 -R o/r --log") return log;
    throw new Error(`unexpected ${path}`);
  };
  const wt = worktree();
  const said = await ciLogFiles(gestures(gh, "o/r"), (raw) => raw)(wt, { number: 6319, checks: "failure" });
  const [file, ...more] = ciLogPaths(wt);
  assert.equal(more.length, 0);
  assert.equal(file, join(ciLogsDir(wt), "1-gates.log"));
  assert.ok(said.includes(`\`${file}\` — le job gates`), said);
  const text = readFileSync(file as string, "utf8");
  assert.match(text, /\nsteps: Set up job success; Run GUT failure\n== Set up job ==\n/);
  assert.match(text, /\n== Run GUT ==\n/);
  assert.match(text, /\* test_shield_blocks\n.*\[Failed\]:  \[1\] expected 3 to equal 5\n/);
  assert.equal(text.split("\n").length, 3 + 2 + 300 + 5003 + 1, "every line is kept");
});

// A C library on GitLab, tested by CTest: its failing test is in the middle of the trace.
test("GitLab, a C library tested by CTest: the failing test is in the file the cook gets, and every failed job has its file (#6330)", async () => {
  const trace = ["section_start:1:build\r\x1b[0K\x1b[32;1mcmake --build build\x1b[0;m", ...filler(1500, "[ 50%] Building C object"), "      Start  3: test_parser", " 3/40 Test  #3: test_parser ......................***Failed    0.02 sec", "test_parser.c:42: expected 7, got 9", ...filler(2500, "      Start  4: test_ok ... Passed"), "The following tests FAILED:", "\t  3 - test_parser (Failed)", "ERROR: Job failed: exit code 8"].join("\n");
  const P = "/api/v4/projects/g%2Fc";
  const server = createServer((req, res) => {
    const key = `${req.method} ${new URL(req.url ?? "/", "http://x").pathname.slice(P.length)}`;
    const json = (body: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (key === "GET /merge_requests/7") return json({ sha: "a".repeat(40) });
    if (key === "GET /pipelines") return json([{ id: 5, status: "failed", source: "merge_request_event", sha: "a".repeat(40) }]);
    if (key === "GET /pipelines/5/jobs") return json([{ id: 11, name: "ctest: linux" }, { id: 12, name: "ctest: linux" }]);
    if (/^GET \/jobs\/1[12]\/trace$/.test(key)) { res.writeHead(200, { "content-type": "text/plain" }); return res.end(trace); }
    res.writeHead(404); res.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v4` });
    const wt = worktree();
    const said = await ciLogFiles(gitlabCi(gl, "g/c"), (raw) => raw)(wt, { number: 7, checks: "failure" });
    assert.deepEqual(ciLogPaths(wt), ["1-ctest-linux.log", "2-ctest-linux.log"].map((name) => join(ciLogsDir(wt), name)));
    for (const file of ciLogPaths(wt)) assert.ok(said.includes(file), said);
    const text = readFileSync(join(ciLogsDir(wt), "1-ctest-linux.log"), "utf8");
    assert.match(text, /Test {2}#3: test_parser \.+\*\*\*Failed {4}0\.02 sec\ntest_parser\.c:42: expected 7, got 9\n/);
    assert.match(text, /The following tests FAILED:\n\t {2}3 - test_parser \(Failed\)\n/);
    assert.doesNotMatch(text, /\x1b|section_start/);
  } finally { server.close(); }
});

test("a log over the size limit keeps its start and its end, and says what was cut (#6330)", async () => {
  const log = [...filler(100, "start"), ...filler(1000, "middle"), ...filler(100, "end")].join("\n");
  const kept = boundedLog(log, 2000);
  assert.ok(kept.length < 2200, String(kept.length));
  assert.match(kept, /^start 0\nstart 1\n/);
  assert.match(kept, /\nend 99$/);
  const [said = ""] = /\[… the kitchen cut .* …\]/.exec(kept) ?? [];
  assert.match(said, /^\[… the kitchen cut \d+ lines \(\d+ characters\) here: a job's log is kept to 2000 characters, its start and its end …\]$/);
  const cut = Number(/cut (\d+) lines/.exec(said)?.[1]);
  assert.equal(kept.split("\n").length - 1 + cut, log.split("\n").length, "the lines kept and the lines said cut are the whole log");
  assert.equal(boundedLog("short"), "short");
  // The real limit, through the file the cook gets, and the limit stated in its prompt.
  const huge = `first line\n${"x".repeat(99)}\n`.repeat(LOG_LIMIT / 50) + "last line";
  const wt = worktree();
  const said2 = await ciLogFiles({ failedLogs: async () => [{ name: "tests", log: huge }] }, (raw) => raw)(wt, { number: 1, checks: "failure" });
  const text = readFileSync(join(ciLogsDir(wt), "1-tests.log"), "utf8");
  assert.ok(text.length <= LOG_LIMIT + 200, String(text.length));
  assert.match(text, /^first line\n/);
  assert.match(text, /\nlast line\n$/);
  assert.match(text, /\[… the kitchen cut \d+ lines/);
  assert.ok(said2.includes(`plus de ${LOG_LIMIT} caractères garde son début et sa fin`), said2);
});

test("the files are the ticket's red CI only: a green delivery leaves none, an older try's are removed, an epic's child gets its branch's, secrets are masked (#6330)", async () => {
  const wt = worktree(), asked: Array<number | string> = [];
  const act = { failedLogs: async (delivery: number | string) => (asked.push(delivery), [{ name: "tests", steps: "Run failure", log: "token ghp_secret rejected" }]) };
  const files = ciLogFiles(act, (raw) => raw.replaceAll("ghp_secret", "[secret]"));
  assert.match(await files(wt, { number: 9, checks: "failure" }), /^La CI de ta PR #9 est rouge/);
  assert.equal(readFileSync(join(ciLogsDir(wt), "1-tests.log"), "utf8"), "steps: Run failure\ntoken [secret] rejected\n");
  assert.equal(await files(wt, { number: 9, checks: "success" }), "");
  assert.equal(existsSync(ciLogsDir(wt)), false, "an older try's logs are removed");
  assert.match(await files(wt, undefined, 4), /^La CI de la branche epic\/4 est rouge/);
  assert.deepEqual(asked, [9, "epic/4"]);
  assert.deepEqual(readdirSync(join(wt, "..")).sort(), ["1", "1.ci"], "beside the folder, never in it");
  // A branch whose result is not over gives no file, nor logs that cannot be read (the send-back comment says why).
  const unread = ciLogFiles({ failedLogs: async () => { throw new Error("the result of epic/4 is missing or unfinished"); } }, (raw) => raw);
  assert.equal(await unread(wt, undefined, 4), "");
  assert.equal(await unread(wt, { number: 9, checks: "failure" }), "");
  assert.equal(existsSync(ciLogsDir(wt)), false);
});

// #5083's job: its log refused (Forbidden), its annotations as GitHub gave them on 1 December 2026.
test("a job whose log is refused is told by its failure annotations, whole, never by its warnings (#5088)", async () => {
  const guard = ["✖ garde de durée (#2129) : aucun test ne dure plus de 2 s", "  - test/kitchen/kitchen.test.ts : le test « slow » dure 12733 ms, la limite est 2000 ms"];
  const message = [...filler(30, "✔ passed"), "ℹ fail 0", "", ...guard, ""].join("\n");
  const notes = [
    { path: ".github", start_line: 2, annotation_level: "warning", message: "Node.js 20 is deprecated." },
    { path: ".github", start_line: 450, annotation_level: "failure", message },
  ];
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/5085")) return JSON.stringify({ head: { sha: "2e31f21" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "tests runtime (1/1)", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/46628478463/job/142576810185" }] });
    if (args[0] === "run") throw new Error('failed to get run log: Get "https://productionresultssa12.blob.core.windows.net/…": Forbidden');
    if (path.includes("check-runs/142576810185/annotations")) return JSON.stringify(notes);
    throw new Error(`unexpected ${path}`);
  };
  const [job] = await gestures(gh, "o/r").failedLogs(5085);
  assert.equal(job?.name, "tests runtime (1/1)");
  assert.equal(job?.log, `.github:450: ${message.trimEnd()}`);
  assert.doesNotMatch(job?.log ?? "", /Node\.js 20 is deprecated/);
});

// The kitchen does not guess which lines matter: no reading of a CI log recognises a test tool's, an engine's or a language's output.
// A red here: give the cook the whole log (`ci/ci-logs.ts`), never a pattern for one more tool.
test("no code that reads a CI log for a cook recognises a test tool's output (#6330)", () => {
  const src = join(import.meta.dirname, "..", "src");
  assert.equal(existsSync(join(src, "failure-lines.ts")), false);
  const markers = [/\[Failed\]/, /SCRIPT ERROR/, /Parse Error/, /ERROR:/, /not ok/, /✖/, /\bFAIL\b/, /%0A/i, /Playwright/, /\bGUT\b/];
  for (const file of ["ci/ci-logs.ts", "code-host/github/github.ts", "code-host/github/ci.ts", "code-host/gitlab/ci.ts", "code-host/gitlab/checks.ts"]) {
    const code = readFileSync(join(src, file), "utf8").split("\n").filter((line) => !/^\s*\/\//.test(line)).join("\n");
    for (const marker of markers) assert.doesNotMatch(code, marker, `${file} recognises a test tool's output`);
  }
});

test("a red PR with no readable failed job says so instead of listing nothing (#6325)", async () => {
  const said = await ciLogsOf({ failedLogs: async () => [] }, (raw) => raw)(7);
  assert.match(said, /No failed job could be named/);
});

test("the comment to the cook and to the supervisor names each failed job, its steps and the end of its log, masked (#6325)", async () => {
  const log = [...filler(200, "passed test_ok"), "- test_shield_blocks", "[Failed]: expected 3 to equal 5 ghp_secretvalue1234", "Totals", "Failures: 1"].join("\n");
  const said = await ciLogsOf({ failedLogs: async () => [{ name: "gates", steps: "Set up job success; Gates failure", log }] }, (raw) => raw.replace("ghp_secretvalue1234", "[secret]"))(7);
  assert.match(said, /\n- gates — Set up job success; Gates failure\n\n````\n/);
  assert.match(said, /- test_shield_blocks\n\[Failed\]: expected 3 to equal 5 \[secret\]\nTotals\nFailures: 1\n````$/);
  assert.doesNotMatch(said, /passed test_ok 100\n|ghp_secret/);
});

test("a secret that sits across the cut of the log's end does not leak into the comment (#6325)", async () => {
  const log = `${"a".repeat(100)}ghp_abcdefghij${"b".repeat(5990)}`;
  const said = await ciLogsOf({ failedLogs: async () => [{ name: "gates", steps: "", log }] }, (raw) => raw.replaceAll("ghp_abcdefghij", "[secret]"))(7);
  assert.match(said, /\[secret\]/);
  assert.doesNotMatch(said, /abcdefghij/);
});

test("a failed job's own failure annotations come before the tail of its log, in the comment and in the cook's file (#6541)", async () => {
  const log = Array.from({ length: 300 }, (_, i) => `tests\tRun\tpassed test_ok ${i}`).join("\n");
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/7")) return JSON.stringify({ head: { sha: "abc" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "tests zone (1/2)", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/21" }] });
    if (path.endsWith("actions/jobs/21")) return JSON.stringify({ steps: [{ name: "Run", conclusion: "failure" }] });
    if (path.includes("check-runs/21/annotations")) return JSON.stringify([{ annotation_level: "failure", title: "tests zone (1/2)", message: "test_shield_blocks: expected 3 to equal 5" }, { annotation_level: "notice", message: "a hint" }]);
    if (args[0] === "run") return log;
    throw new Error(`unexpected ${path}`);
  };
  const act = gestures(gh, "o/r");
  const said = await ciLogsOf(act, (raw) => raw)(7);
  assert.match(said, /failure annotations:\n\n````\ntests zone \(1\/2\): test_shield_blocks: expected 3 to equal 5\n````\n\n````\n/);
  assert.doesNotMatch(said, /a hint/);
  const wt = worktree();
  await ciLogFiles(act, (raw) => raw)(wt, { number: 7, checks: "failure" });
  assert.match(readFileSync(ciLogPaths(wt)[0] as string, "utf8"), /^conclusion: failure\nrun: https:\/\/github.com\/o\/r\/actions\/runs\/1\/job\/21\nsteps: Run failure\nfailure annotations:\ntests zone \(1\/2\): test_shield_blocks: expected 3 to equal 5\n== Run ==\n/);
});

// #6694's 'terminal (macos)': timed out, its only annotation says it was cancelled, no log (#6696).
const timedOutGh = (conclusion: string) => async (args: string[]) => {
  const path = args.join(" ");
  if (path.includes("/pulls/6695")) return JSON.stringify({ head: { sha: "5283cc8" } });
  if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "terminal (macos)", conclusion, html_url: "https://github.com/o/r/actions/runs/9/job/88" }] });
  if (path.includes("actions/jobs/88")) return JSON.stringify({ steps: [{ name: "Set up job", conclusion: "success" }, { name: "Run tests", conclusion: "cancelled" }] });
  if (args[0] === "run") throw new Error("log not found");
  if (path.includes("check-runs/88/annotations")) return JSON.stringify([{ annotation_level: "failure", message: "The operation was canceled." }]);
  throw new Error(`unexpected ${path}`);
};

for (const conclusion of ["timed_out", "cancelled"]) {
  test(`a ${conclusion} job without a log is named with its conclusion, its steps and its run (#6696)`, async () => {
    const [job] = await gestures(timedOutGh(conclusion), "o/r").failedLogs(6695);
    assert.equal(job?.name, "terminal (macos)");
    assert.equal(job?.conclusion, conclusion);
    assert.equal(job?.unlogged, true);
    const said = await ciLogsOf(gestures(timedOutGh(conclusion), "o/r"), (raw) => raw)(6695);
    assert.match(said, new RegExp(`- terminal \\(macos\\) \\(${conclusion}\\) https://github.com/o/r/actions/runs/9/job/88 — Set up job success; Run tests cancelled`));
    assert.doesNotMatch(said, /No failed job could be named/);
    const wt = worktree();
    await ciLogFiles(gestures(timedOutGh(conclusion), "o/r"), (raw) => raw)(wt, { number: 6695, checks: "failure" });
    assert.match(readFileSync(ciLogPaths(wt)[0] as string, "utf8"), new RegExp(`^conclusion: ${conclusion}\nrun: https://github.com/o/r/actions/runs/9/job/88\nsteps: Set up job success; Run tests cancelled\n`));
  });
}

test("a job that also fails without a log on the base branch waits for the base and is not delivered-again-parked (#6696)", async () => {
  const comments: string[] = [];
  const unlogged = async () => [{ name: "terminal (macos)", conclusion: "timed_out", unlogged: true as const, log: "(no log)" }];
  const state = mkdtempSync(join(tmpdir(), "base-"));
  const again = redAgainstBase({ act: { failedLogs: unlogged, comment: async (_n: number, text: string) => { comments.push(text); } } as unknown as Gestures, state, base: "main", now: () => 0, baseFor: () => "main", mergeIn: async () => {}, log: () => {} });
  const issue = { number: 6694, labels: [], title: "t" } as unknown as Issue;
  assert.equal(await again(issue, { number: 6695, issue: 6694, checks: "failure", failing: [], conflicting: false } as unknown as PullRequest), null);
  assert.match(comments[0] ?? "", /also fails on main: terminal \(macos\)/);
});

const notAcquiredGh = async (args: string[]) => {
  const path = args.join(" ");
  if (path.includes("/pulls/6698")) return JSON.stringify({ head: { sha: "abc1234" } });
  if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "terminal (macos)", conclusion: "cancelled", html_url: "https://github.com/o/r/actions/runs/9/job/88" }] });
  if (path.includes("actions/jobs/88")) return JSON.stringify({ steps: [] });
  if (args[0] === "run") throw new Error("log not found");
  if (path.includes("check-runs/88/annotations")) return JSON.stringify([{ annotation_level: "failure", message: "The job was not acquired by Runner of type hosted even after multiple attempts" }]);
  throw new Error(`unexpected ${path}`);
};

test("a cancelled job whose steps never ran is read as unstarted (#6698)", async () => {
  const [job] = await gestures(notAcquiredGh, "o/r").failedLogs(6698);
  assert.equal(job?.unstarted, true);
  const [started] = await gestures(timedOutGh("cancelled"), "o/r").failedLogs(6695);
  assert.equal(started?.unstarted, undefined);
});

test("a PR whose only failed job was never acquired by a runner counts no try, sends no cook, parks nothing, and runs the job again with a growing delay (#6698)", async () => {
  let clock = 0;
  const comments: string[] = [], reruns: number[] = [], sent: boolean[] = [];
  const act = { ...gestures(notAcquiredGh, "o/r"), comment: async (_n: number, text: string) => { comments.push(text); }, failedJobs: async () => [{ run: 9, job: 88 }], rerunFailed: async (run: number) => { reruns.push(run); } } as unknown as Gestures;
  const dir = mkdtempSync(join(tmpdir(), "tries-"));
  const redTry = ciTries({ file: join(dir, "tries.json"), waitFile: join(dir, "waits.json"), act, now: () => clock, log: () => {} });
  const issue = { number: 6694, labels: [] } as unknown as Issue, pr = { number: 6698, issue: 6694, head: "abc1234", checks: "failure", failing: [], conflicting: false } as unknown as PullRequest;
  const tick = () => redTry(issue, pr, "red", async () => "", async (_details, counts) => { sent.push(counts); });
  await tick();
  clock = RERUN_BACKOFF_MS - 1; await tick();
  assert.deepEqual(reruns, []);
  clock = RERUN_BACKOFF_MS; await tick();
  assert.deepEqual(reruns, [9]);
  clock += RERUN_BACKOFF_MS; await tick();
  assert.deepEqual(reruns, [9]);
  clock += RERUN_BACKOFF_MS; await tick();
  assert.deepEqual(reruns, [9, 9]);
  clock = RUNNER_WAIT_SAID_MS; await tick(); await tick();
  assert.deepEqual(sent, []);
  assert.equal(comments.length, 1);
  assert.match(comments[0] ?? "", /Infrastructure wait, not a refusal/);
  assert.doesNotMatch(comments[0] ?? "", /parked|delivered again/i);
});
