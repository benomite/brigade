import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts", "stranger-trial", "stranger-trial.sh");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("the stranger-trial script is valid bash, refuses an unknown target and says its usage", () => {
  assert.equal(spawnSync("bash", ["-n", SCRIPT]).status, 0);
  const run = spawnSync("bash", [SCRIPT, "windows"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /usage: .*macos\|linux/);
});

test("the script makes each machine apart and destroys it on exit", () => {
  const script = read("scripts/stranger-trial/stranger-trial.sh");
  assert.match(script, /machine="stranger-trial-.*\$\(date .*\)-\$\$"/);
  assert.match(script, /trap destroy EXIT/);
  assert.match(script, /tart delete/);
  assert.match(script, /rm -rf "\$machine_dir"/);
});

test("scripts/README.md gives the usage of both targets", () => {
  const readme = read("scripts/README.md");
  assert.match(readme, /stranger-trial\.sh macos/);
  assert.match(readme, /stranger-trial\.sh linux/);
});

test("docs/stranger-trial.md gives the protocol, the snag record, the report path and the step times", () => {
  const doc = read("docs/stranger-trial.md");
  for (const phrase of ["repository page", "Never reads the source", "one ticket per snag", "the step", "what was seen", "what was expected", "docs/stranger-trial/<YYYY-MM-DD>-<os>.md", "newcomer-times.jsonl", "newcomer-times.md"]) {
    assert.ok(doc.includes(phrase), phrase);
  }
});

test("the linux machine is an Ubuntu Desktop made by quickget, played by quickemu with a display, kept until its qemu exits, then killed and destroyed", { skip: process.arch !== "x64" }, () => {
  const bin = mkdtempSync(join(tmpdir(), "stranger-bin-"));
  const log = join(bin, "calls.log");
  const stubs: Record<string, string> = {
    quickget: `mkdir -p ubuntu-24.04\necho "quickget $* in $PWD" >> "${log}"`,
    quickemu: `if [ "$3" = "--kill" ]; then echo "quickemu $* in $PWD" >> "${log}"; exit 0; fi
echo "quickemu $* in $PWD" >> "${log}"
( sleep 0.2; if [ -d "$PWD" ]; then echo "folder-present-when-vm-exited" >> "${log}"; fi ) >/dev/null 2>&1 &
echo $! > ubuntu-24.04/ubuntu-24.04.pid`,
  };
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const run = spawnSync("bash", [SCRIPT, "linux"], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: bin, STRANGER_TRIAL_POLL: "0.1" } });
  assert.equal(run.status, 0, run.stderr);
  const [getCall = "", emuCall = "", ...afterPlay] = readFileSync(log, "utf8").trim().split("\n");
  assert.match(getCall, /^quickget ubuntu 24\.04 in /);
  assert.match(emuCall, /^quickemu --vm ubuntu-24\.04\.conf --display gtk in /);
  const machineDir = emuCall.split(" in ")[1] ?? "";
  assert.match(machineDir, /stranger-trial-linux-\d{8}-\d{6}-\d+\./);
  assert.deepEqual(afterPlay.map((line) => line.replace(/ in .*/, "")), ["folder-present-when-vm-exited", "quickemu --vm ubuntu-24.04.conf --kill"]);
  assert.equal(existsSync(machineDir), false);
});
