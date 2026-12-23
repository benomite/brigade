// The workflow publier-app-retard, played for real: its step's bash, with a fake `gh` that answers what GitHub said on
// Dec 22 (no macos-15 runner all day). The fake applies `--jq` with the real jq, as gh does; without jq, it is skipped.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const workflow = readFileSync(join(root, ".github/workflows/publier-app-retard.yml"), "utf8");
const hasJq = spawnSync("jq", ["--version"]).status === 0;

// The `run: |` block of the step, dedented.
function stepScript(): string {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line.includes("name: Dire à la cuisine")) + 1;
  assert.match(lines[start] ?? "", /^\s+run: \|$/);
  const body = lines.slice(start + 1);
  const end = body.findIndex((line) => line.trim() !== "" && !line.startsWith("          "));
  return (end === -1 ? body : body.slice(0, end)).map((line) => line.slice(10)).join("\n");
}

const job = (name: string, conclusion: string, runner = "GitHub Actions 3") => ({ id: name.length, name, status: "completed", conclusion, runner_name: conclusion === "cancelled" && name === "mac" ? "" : runner, labels: [name === "mac" ? "macos-15" : "ubuntu-latest"], created_at: "2026-12-22T12:00:00Z", html_url: "https://x/job", steps: [] });
const answers = {
  releases: [{ tagName: "station-v9", publishedAt: "2026-12-22T21:00:00Z", isDraft: false }, { tagName: "app-v1.4.2", publishedAt: "2026-12-22T11:42:00Z", isDraft: false }, { tagName: "app-v1.4.1", publishedAt: "2026-12-21T09:00:00Z", isDraft: false }],
  runs: [
    { databaseId: 3, url: "https://x/runs/3", headSha: "3333333aaa", createdAt: "2026-12-22T20:00:00Z", status: "completed", conclusion: "cancelled", attempt: 2 },
    { databaseId: 2, url: "https://x/runs/2", headSha: "2222222aaa", createdAt: "2026-12-22T12:00:00Z", status: "completed", conclusion: "cancelled", attempt: 2 },
    { databaseId: 1, url: "https://x/runs/1", headSha: "1111111aaa", createdAt: "2026-12-22T11:00:00Z", status: "completed", conclusion: "success", attempt: 1 },
  ],
  jobs: { jobs: [job("decider", "success"), job("detecter-secrets", "success"), job("mac", "cancelled"), job("windows", "success"), job("publier", "skipped"), job("alerter", "skipped")] },
};

function play(open: unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), "retard-"));
  writeFileSync(join(dir, "answers.json"), JSON.stringify({ ...answers, open }));
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const dir = ${JSON.stringify(dir)};
const args = process.argv.slice(2);
appendFileSync(dir + "/calls.jsonl", JSON.stringify(args) + "\\n");
const a = JSON.parse(readFileSync(dir + "/answers.json", "utf8"));
const line = args.join(" ");
const data = line.startsWith("release list") ? a.releases : line.startsWith("run list") ? a.runs : line.startsWith("issue list") ? a.open
  : /^api repos\\/o\\/r\\/actions\\/runs\\/\\d+\\/jobs/.test(line) ? a.jobs : line.startsWith("api repos/o/r") ? { private: false } : undefined;
if (data === undefined) process.exit(0);
const jq = args.indexOf("--jq");
if (jq === -1) process.stdout.write(JSON.stringify(data) + "\\n");
else process.stdout.write(spawnSync("jq", ["-cr", args[jq + 1]], { input: JSON.stringify(data), encoding: "utf8" }).stdout);
`);
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(join(dir, "summary.md"), "");
  const result = spawnSync("bash", ["-c", stepScript()], { cwd: root, encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_REPO: "o/r", RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: join(dir, "summary.md") } });
  assert.equal(result.status, 0, result.stderr);
  const calls = readFileSync(join(dir, "calls.jsonl"), "utf8").trim().split("\n").map((one) => JSON.parse(one) as string[]);
  const bodyOf = (call: string[]) => readFileSync(call[call.indexOf("--body-file") + 1] ?? "", "utf8");
  return { calls, bodyOf, summary: readFileSync(join(dir, "summary.md"), "utf8") };
}

test("publier-app-retard runs every hour on its own", () => {
  assert.match(workflow, /schedule:\n\s+- cron: "\d+ \* \* \* \*"/);
  assert.match(workflow, /issues: write/);
});

test("publier-app-retard opens a Brigade ticket that names the job with no runner and the reruns, after hours without an app (#6279)", { skip: !hasJq && "jq is not installed" }, () => {
  const { calls, bodyOf } = play([]);
  assert.ok(calls.some((call) => call.join(" ") === "api repos/o/r/actions/runs/3/jobs?per_page=100 --jq " + call.at(-1)), "the jobs of a run since the release are read");
  assert.ok(!calls.some((call) => call.join(" ").startsWith("api repos/o/r/actions/runs/1/")), "a run before the latest app release is not read");
  const create = calls.find((call) => call[0] === "issue" && call[1] === "create");
  assert.ok(create, "a ticket is opened");
  assert.match(create[create.indexOf("--title") + 1] ?? "", /^publier-app: main was not published for \d+ hours, mac got no runner$/);
  const body = bodyOf(create);
  assert.match(body, /since `app-v1\.4\.2`/);
  assert.match(body, /- `mac` \(runs-on `macos-15`\): no runner was assigned/);
  assert.match(body, /https:\/\/x\/runs\/3 on `3333333`.*2 attempts \(1 rerun\)/);
  assert.doesNotMatch(body, /chef/i);
});

test("publier-app-retard rewrites its open ticket's body only when the diagnosis changed, never as a comment the kitchen would not read (#6279)", { skip: !hasJq && "jq is not installed" }, () => {
  const stale = { number: 77, title: "publier-app: main was not published for 4 hours, mac got no runner", body: "x\n<!-- publier-app-diagnosis: 2.2:mac=no-runner -->", createdAt: "2026-12-22T16:00:00Z" };
  const rewritten = play([stale]);
  const edit = rewritten.calls.find((call) => call[0] === "issue" && call[1] === "edit");
  assert.ok(edit);
  assert.equal(edit[2], "77");
  assert.match(rewritten.bodyOf(edit), /<!-- publier-app-diagnosis: 3\.2:mac=no-runner -->/);
  assert.ok(!rewritten.calls.some((call) => call[0] === "issue" && ["create", "comment"].includes(call[1] ?? "")));
  const same = play([{ ...stale, body: "x\n<!-- publier-app-diagnosis: 3.2:mac=no-runner -->" }]);
  assert.ok(!same.calls.some((call) => call[0] === "issue" && ["create", "edit", "comment"].includes(call[1] ?? "")), "the same diagnosis is not written again");
});
