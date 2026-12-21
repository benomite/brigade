// The CI checks a cook runs before delivering, chosen from the files it changed, and the refusal of a delivery whose checks are red (#6137).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ciGate, CI_CHECKS, deliveryCheck, planChecks } from "../src/ci-checks.ts";

const WORKFLOW = `name: ci
on:
  pull_request:
    paths:
      - "app/**"
      - src/*.ts
    paths-ignore: [app/docs/**]
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - name: Lint
        run: |
          test -f app/ok
          echo fine
  mac:
    runs-on: macos-latest
    steps:
      - run: make
  matrix:
    runs-on: ubuntu-latest
    steps:
      - run: echo \${{ matrix.part }}; false
`;
const ci = [{ name: "ci.yml", text: WORKFLOW }];

test("the checks are chosen from the changed files: a job runs when a path filter covers a file, a job that cannot run here is named (#6137)", () => {
  const plan = planChecks(["app/x.ts"], ci);
  assert.deepEqual(plan.map((c) => [c.id, c.script === null ? c.why : "runs"]), [["ci.yml / lint", "runs"], ["ci.yml / mac", "runs on macos-latest"], ["ci.yml / matrix", "it reads GitHub's context (${{ }})"]]);
  assert.equal(plan[0]?.script, "test -f app/ok\necho fine");
  assert.equal(planChecks(["src/a.ts"], ci).length, 3);
  assert.equal(planChecks(["src/deep/a.ts"], ci).length, 0, "`*` does not cross a folder");
});

test("a job that reads GitHub's context in an env, an if or the workflow env is not run locally and blocks nothing (#6137)", () => {
  const text = `on:
  pull_request:
env:
  TOP: \${{ github.sha }}
jobs:
  plan:
    runs-on: ubuntu-latest
    steps:
      - run: test -n "$EVENT"
        env:
          EVENT: \${{ github.event_name }}
  taille:
    if: \${{ github.event_name == 'pull_request' }}
    runs-on: ubuntu-latest
    steps:
      - run: git fetch origin "$BASE"
  bare:
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    steps:
      - run: false
`;
  const plan = planChecks(["a.ts"], [{ name: "tests.yml", text }]);
  assert.deepEqual(plan.map((c) => c.script), [null, null, null]);
  assert.equal(ciGate(plan, null, "t", "cmd"), null);
  const own = planChecks(["a.ts"], [{ name: "tests.yml", text: text.replace(/^env:\n  TOP.*\n/m, "").replace(/\$\{\{ github.event_name \}\}/, "x").replace(/if: \$\{\{.*\}\}/, "").replace(/if: github.*\n/, "") }]);
  assert.deepEqual(own.map((c) => c.script === null), [false, false, false], "without context reads the jobs run");
});

test("a job with a working-directory, services or a container is not run locally and blocks nothing (#6137)", () => {
  const job = (id: string, extra: string) => `  ${id}:\n    runs-on: ubuntu-latest\n${extra}    steps:\n      - run: npm test\n`;
  const wf = (head: string, jobs: string) => `on:\n  pull_request:\n${head}jobs:\n${jobs}`;
  const plan = (text: string) => planChecks(["a.ts"], [{ name: "w.yml", text }]);
  const step = plan(wf("", `  web:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n        working-directory: web\n`));
  const defaults = plan(wf("defaults:\n  run:\n    working-directory: web\n", job("a", "")));
  const jobDefaults = plan(wf("", job("a", "    defaults:\n      run:\n        working-directory: web\n")));
  const services = plan(wf("", job("a", "    services:\n      db:\n        image: postgres\n")));
  const container = plan(wf("", job("a", "    container: node:20\n")));
  for (const p of [step, defaults, jobDefaults, services, container]) {
    assert.deepEqual(p.map((c) => c.script), [null]);
    assert.equal(ciGate(p, null, "t", "cmd"), null);
  }
  assert.deepEqual(plan(wf("", job("a", ""))).map((c) => c.script), ["npm test"], "a plain job is run");
});

test("a change no workflow covers runs no check (#6137)", () => {
  assert.deepEqual(planChecks(["README.md", "app/docs/a.md"], ci), []);
  assert.deepEqual(planChecks([], ci), []);
  assert.deepEqual(planChecks(["app/x"], [{ name: "push.yml", text: "on:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: false\n" }]), []);
  assert.equal(ciGate([], null, "t", "cmd"), null);
  assert.equal(ciGate(planChecks(["app/x"], ci).filter((c) => c.script === null), null, "t", "cmd"), null, "a check that cannot run here blocks nothing");
});

test("a delivery whose checks were not run, or ran red, or ran on another tree, is refused; a green one passes (#6137)", () => {
  const checks = planChecks(["app/x"], ci);
  assert.match(ciGate(checks, null, "t1", "run it") as string, /ci\.yml \/ lint.*not run.*`run it`/);
  assert.match(ciGate(checks, { tree: "t0", ran: [], red: [], notRun: [] }, "t1", "run it") as string, /not run/);
  assert.match(ciGate(checks, { tree: "t1", ran: [], red: ["ci.yml / lint"], notRun: [] }, "t1", "run it") as string, /ci\.yml \/ lint are red/);
  assert.equal(ciGate(checks, { tree: "t1", ran: ["ci.yml / lint"], red: [], notRun: [] }, "t1", "run it"), null);
});

test("a branch that breaks a check is refused until the cook fixes it and runs the checks again (#6137)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-checks-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=k", "-c", "user.email=k@k", ...args], { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  mkdirSync(join(dir, "app"));
  writeFileSync(join(dir, ".github/workflows/ci.yml"), WORKFLOW);
  git("add", "."); git("commit", "-qm", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const gitAsync = async (cwd: string, args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const refused = () => deliveryCheck(gitAsync, dir, dir, "main", "HEAD", "cmd");
  const runTool = () => spawnSync("node", [CI_CHECKS, "main"], { cwd: dir, encoding: "utf8" });
  writeFileSync(join(dir, "app/x.ts"), "1\n");
  git("add", "."); git("commit", "-qm", "work");
  assert.match((await refused()) as string, /not run/);
  const red = runTool();
  assert.equal(red.status, 1, red.stderr);
  assert.match(red.stdout, /CI checks red: ci\.yml \/ lint/);
  assert.match(red.stdout, /not run locally: ci\.yml \/ mac: runs on macos-latest; ci\.yml \/ matrix/);
  assert.match((await refused()) as string, /are red/);
  writeFileSync(join(dir, "app/ok"), "");
  git("add", "."); git("commit", "-qm", "fix");
  assert.match((await refused()) as string, /not run/, "a new tree needs its own run");
  const green = runTool();
  assert.equal(green.status, 0, green.stderr);
  assert.match(green.stdout, /CI checks ran: ci\.yml \/ lint/);
  assert.equal(await refused(), null);
  writeFileSync(join(dir, "app/dirty"), "");
  assert.equal(runTool().status, 2, "uncommitted work is not checked");
});
