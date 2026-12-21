// GitLab's CI half of the code host against a fake GitLab API: the pipelines of a commit as runs, the verdict, the failed jobs and their trace tails, cancel, retry, an epic branch's result and the base's last pipelines.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { checksOf, baseFacts, gitlabCi, hasRun, resultOf, whatFailed } from "../../src/code-host/gitlab/checks.ts";
import { gitlabApi } from "../../src/kitchen/gitlab.ts";

type Pipeline = { id: number; status: string; source: string; ref: string; sha: string; updated_at?: string };
const P = "/api/v4/projects/g%2Fp";
const pipe = (id: number, status: string, sha = "a".repeat(40), ref = "main", source = "push"): Pipeline => ({ id, status, source, ref, sha, updated_at: "2026-01-01T00:00:00Z" });
const TRACE = "section_start:1:step\r\x1b[0K\x1b[32;1mRunning\x1b[0;m\nnpm test\n✖ the duration guard: 3000 ms, limit 2000 ms\n  - test/a.ts\nERROR: Job failed: exit code 1\n";

async function fake(world: { pipelines: Pipeline[]; jobs?: Record<number, Array<{ id: number; name: string; allow_failure?: boolean }>>; ci?: boolean; head?: string }) {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x"), key = `${req.method} ${url.pathname.slice(P.length)}`;
    seen.push(`${req.method} ${url.pathname.slice(P.length)}${url.search}`);
    const json = (body: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const sha = url.searchParams.get("sha"), ref = url.searchParams.get("ref");
    if (key === "GET /pipelines") return json(world.pipelines.filter((one) => (!sha || one.sha === sha) && (!ref || one.ref === ref)));
    const jobs = /^GET \/pipelines\/(\d+)\/jobs$/.exec(key); if (jobs) return json(world.jobs?.[Number(jobs[1])] ?? []);
    const trace = /^GET \/jobs\/(\d+)\/trace$/.exec(key); if (trace) { if (trace[1] === "99") return json({ message: "404 Not Found" }, 404); res.writeHead(200, { "content-type": "text/plain" }); return res.end(TRACE); }
    if (key.startsWith("POST /pipelines/")) return json({ id: 1 });
    if (key === "GET /merge_requests/7") return json({ sha: "a".repeat(40) });
    if (key === "GET /repository/commits/cook%2F1-github" || key === "GET /repository/commits/epic%2F1") return json({ id: "a".repeat(40) });
    if (key === "GET /repository/commits") return json([{ id: world.head ?? "b".repeat(40), committed_date: "2026-02-02T00:00:00Z" }]);
    if (key === "GET /repository/files/.gitlab-ci.yml") return world.ci === false ? json({ message: "404 File Not Found" }, 404) : json({ file_name: ".gitlab-ci.yml" });
    return json({ message: `404 ${key}` }, 404);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v4` });
  return { gl, seen, close: () => server.close() };
}

test("success: the pipelines of a commit are runs, and the verdict is success", async () => {
  const world = await fake({ pipelines: [pipe(1, "success"), pipe(2, "running", "c".repeat(40))] });
  try {
    const ci = gitlabCi(world.gl, "g/p");
    assert.deepEqual(await ci.runs("a".repeat(40)), [{ id: 1, name: "pipeline #1", event: "push", status: "completed", conclusion: "success" }]);
    assert.deepEqual(await ci.failedJobs("a".repeat(40)), []);
    assert.deepEqual(checksOf([pipe(1, "success")]), { checks: "success", failing: [] });
  } finally { world.close(); }
});

test("failure: the failed jobs (not one allowed to fail) and the tail of each trace, without colours or section markers", async () => {
  const sha = "a".repeat(40), jobs = { 5: [{ id: 11, name: "test" }, { id: 12, name: "lint", allow_failure: true }] };
  const world = await fake({ pipelines: [pipe(5, "failed")], jobs });
  try {
    const ci = gitlabCi(world.gl, "g/p");
    assert.deepEqual(await ci.failedJobs(sha), [{ run: 5, job: 11 }]);
    const [log, ...more] = await ci.failedLogs(7);
    assert.equal(more.length, 0);
    assert.equal(log?.name, "test");
    assert.match(log?.log ?? "", /✖ the duration guard: 3000 ms, limit 2000 ms\n {2}- test\/a\.ts/);
    assert.doesNotMatch(log?.log ?? "", /\x1b|section_start/);
    assert.deepEqual((await ci.failedLogs("cook/1-github")).map((one) => one.name), ["test"]);
    // A red verdict carries when its last red pipeline ended (#6139).
    assert.deepEqual(checksOf([pipe(5, "failed")], ["test"]), { checks: "failure", failing: ["test"], redAt: Date.parse("2026-01-01T00:00:00Z") });
    assert.deepEqual(checksOf([pipe(5, "failed")]), { checks: "failure", failing: ["pipeline #5"], redAt: Date.parse("2026-01-01T00:00:00Z") });
  } finally { world.close(); }
});

test("a trace that cannot be read says so instead of failing the others", async () => {
  const world = await fake({ pipelines: [pipe(5, "failed")], jobs: { 5: [{ id: 99, name: "build" }, { id: 11, name: "test" }] } });
  try {
    const logs = await gitlabCi(world.gl, "g/p").failedLogs(7);
    assert.match(logs[0]?.log ?? "", /^\(log unreadable: gitlab GET .*404/);
    assert.match(logs[1]?.log ?? "", /duration guard/);
    assert.equal((await gitlabCi(world.gl, "g/p").failedLogs(7, 1)).length, 1);
  } finally { world.close(); }
});

test("pending: a pipeline still running is pending and says so; a branch's result waits for it", async () => {
  const sha = "a".repeat(40), world = await fake({ pipelines: [pipe(1, "failed", sha, "epic/1", "push"), pipe(2, "running", sha, "epic/1", "merge_request_event")] });
  try {
    assert.deepEqual(checksOf([pipe(1, "success"), pipe(2, "pending", "a".repeat(40), "main", "merge_request_event")]), { checks: "pending", failing: [], suite: true });
    assert.deepEqual(await resultOf(world.gl, "g/p", "epic/1", sha), { state: "waiting", failures: [] });
    assert.equal((await gitlabCi(world.gl, "g/p").runs(sha))[1]?.status, "in_progress");
    await assert.rejects(gitlabCi(world.gl, "g/p").failedLogs("epic/1"), /missing or unfinished/);
  } finally { world.close(); }
});

test("no pipeline at all (no .gitlab-ci.yml) is `none`, and the branch has no run; a retry replaces a failed pipeline of the same source", async () => {
  const sha = "a".repeat(40), world = await fake({ pipelines: [] });
  try {
    assert.deepEqual(checksOf([]), { checks: "none", failing: [] });
    assert.deepEqual(checksOf([pipe(1, "skipped")]), { checks: "none", failing: [] });
    assert.equal(await hasRun(world.gl, "g/p", "epic/1", sha), false);
    assert.deepEqual(await resultOf(world.gl, "g/p", "epic/1", sha), { state: "waiting", failures: [] });
    assert.deepEqual(checksOf([pipe(1, "failed"), pipe(2, "success")]), { checks: "success", failing: [] });
  } finally { world.close(); }
});

test("an epic branch's result: green, or red with the failing jobs, which whatFailed tells with their traces (masked)", async () => {
  const sha = "a".repeat(40), world = await fake({ pipelines: [pipe(3, "failed", sha, "epic/1")], jobs: { 3: [{ id: 11, name: "test" }] } });
  try {
    assert.equal(await hasRun(world.gl, "g/p", "epic/1", sha), true);
    const result = await resultOf(world.gl, "g/p", "epic/1", sha);
    assert.equal(result.state, "red");
    assert.deepEqual(result.failures.map((one) => [one.run, one.job, one.name]), [["pipeline #3", 11, "test"]]);
    const told = await whatFailed(world.gl, "g/p", result.failures, (raw) => raw.replace("duration guard", "***"));
    assert.match(told, /^- pipeline #3 \/ test:\n(?:.*\n)*? {2}✖ the \*\*\*: 3000 ms/);
    const green = await fake({ pipelines: [pipe(4, "success", sha, "epic/1")] });
    try { assert.deepEqual(await resultOf(green.gl, "g/p", "epic/1", sha), { state: "green", failures: [] }); } finally { green.close(); }
  } finally { world.close(); }
});

test("cancel and retry of failed jobs are the pipeline's own calls; a cancel that fails is not an error", async () => {
  const world = await fake({ pipelines: [] });
  try {
    const ci = gitlabCi(world.gl, "g/p");
    await ci.cancelRun(8); await ci.rerunFailed(9);
    assert.deepEqual(world.seen, ["POST /pipelines/8/cancel", "POST /pipelines/9/retry"]);
    const gone = gitlabCi(gitlabApi({ GITLAB_TOKEN: "t" }, { base: "http://127.0.0.1:1/api/v4", fetch: () => Promise.reject(new Error("down")) }), "g/p");
    await gone.cancelRun(8);
    await assert.rejects(gone.rerunFailed(9), /down/);
  } finally { world.close(); }
});

test("the base: its last pipelines, its last commit's pipeline with the failing job's trace; a commit that ran nothing says why", async () => {
  const head = "b".repeat(40), world = await fake({ pipelines: [pipe(1, "success", "a".repeat(40)), pipe(2, "failed", head)], jobs: { 2: [{ id: 11, name: "test" }] }, head });
  try {
    const facts = await baseFacts(world.gl, "g/p", "main", (raw) => raw);
    assert.match(facts, /^derniers pipelines de la branche, un par source :\npipeline #2 \(push bbbbbbbb\) : failure/);
    assert.match(facts, /dernière fusion : 2026-02-02T00:00:00Z\npipeline\(s\) du dernier commit bbbbbbbb : pipeline #2 \[push\] : failure/);
    assert.match(facts, /failing jobs of those pipelines.*\n- pipeline #2 \/ test:\n(?:.*\n)*? {2}✖ the duration guard/);
    assert.ok(world.seen.some((one) => one.startsWith("GET /pipelines?ref=main&per_page=100")), world.seen.join("\n"));
  } finally { world.close(); }
  const bare = await fake({ pipelines: [], ci: false });
  try { assert.match(await baseFacts(bare.gl, "g/p", "main", (raw) => raw), /aucun run terminé\n.*no pipeline is expected for this commit: main has no \.gitlab-ci\.yml/s); } finally { bare.close(); }
  const lost = await fake({ pipelines: [pipe(1, "success", "a".repeat(40))], ci: true });
  try { assert.match(await baseFacts(lost.gl, "g/p", "main", (raw) => raw), /expected pipeline missing: NO pipeline exists for it/); } finally { lost.close(); }
});
