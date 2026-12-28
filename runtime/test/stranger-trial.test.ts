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

function stubDir(stubs: Record<string, string>): string {
  const bin = mkdtempSync(join(tmpdir(), "stranger-bin-"));
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  return bin;
}

function hostStubs(os: string, arch: string): Record<string, string> {
  return { uname: `if [ "$1" = "-s" ]; then echo ${os}; else echo ${arch}; fi`, sysctl: "echo 1" };
}

function runLinuxTrial(bin: string, extraEnv: Record<string, string> = {}) {
  const kvm = join(bin, "kvm");
  writeFileSync(kvm, "");
  return spawnSync("bash", [SCRIPT, "linux"], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: bin, STRANGER_TRIAL_POLL: "0.1", STRANGER_TRIAL_KVM_DEVICE: kvm, ...extraEnv } });
}

const vmStubs = (log: string): Record<string, string> => ({
  quickget: `mkdir -p ubuntu-24.04\necho "quickget $* in $PWD" >> "${log}"`,
  quickemu: `if [ "$3" = "--kill" ]; then echo "quickemu $* in $PWD" >> "${log}"; exit 0; fi
echo "quickemu $* in $PWD" >> "${log}"
( sleep 0.2; if [ -d "$PWD" ]; then echo "folder-present-when-vm-exited" >> "${log}"; fi ) >/dev/null 2>&1 &
echo $! > ubuntu-24.04/ubuntu-24.04.pid`,
});

test("the linux machine is an Ubuntu Desktop made by quickget, played by quickemu with a display, kept until its qemu exits, then killed and destroyed", () => {
  const log = join(mkdtempSync(join(tmpdir(), "stranger-log-")), "calls.log");
  const run = runLinuxTrial(stubDir({ ...hostStubs("Linux", "x86_64"), ...vmStubs(log) }));
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /linux trial on linux\/x86_64: image ubuntu 24\.04 \(x86_64\), hypervisor KVM/);
  const [getCall = "", emuCall = "", ...afterPlay] = readFileSync(log, "utf8").trim().split("\n");
  assert.match(getCall, /^quickget ubuntu 24\.04 in /);
  assert.match(emuCall, /^quickemu --vm ubuntu-24\.04\.conf --display gtk in /);
  const machineDir = emuCall.split(" in ")[1] ?? "";
  assert.match(machineDir, /stranger-trial-linux-\d{8}-\d{6}-\d+\./);
  assert.deepEqual(afterPlay.map((line) => line.replace(/ in .*/, "")), ["folder-present-when-vm-exited", "quickemu --vm ubuntu-24.04.conf --kill"]);
  assert.equal(existsSync(machineDir), false);
});

for (const [uname, arch, os, hypervisor, image, display] of [
  ["Linux", "aarch64", "linux", "KVM", "quickget --arch aarch64 ubuntu 24.04", "gtk"],
  ["Darwin", "arm64", "macos", "Hypervisor.framework", "quickget --arch aarch64 ubuntu 24.04", "cocoa"],
  ["Darwin", "x86_64", "macos", "Hypervisor.framework", "quickget ubuntu 24.04", "cocoa"],
] as const) {
  test(`the linux trial on ${uname} ${arch} picks the ${image.includes("--arch") ? "arm64" : "x86_64"} image and ${hypervisor}`, () => {
    const log = join(mkdtempSync(join(tmpdir(), "stranger-log-")), "calls.log");
    const run = runLinuxTrial(stubDir({ ...hostStubs(uname, arch), ...vmStubs(log) }));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, new RegExp(`linux trial on ${os}/.*hypervisor ${hypervisor.replace(".", "\\.")}`));
    assert.ok(readFileSync(log, "utf8").startsWith(image + " in "), readFileSync(log, "utf8"));
    assert.match(readFileSync(log, "utf8"), new RegExp(`quickemu --vm ubuntu-24\\.04\\.conf --display ${display} in `));
  });
}

for (const missing of ["quickget", "quickemu"]) {
  test(`a capable host without ${missing} stops with exit 1 and says it is missing`, () => {
    const present = Object.entries(vmStubs("/dev/null")).filter(([name]) => name !== missing);
    const run = runLinuxTrial(stubDir({ ...hostStubs("Linux", "x86_64"), ...Object.fromEntries(present) }));
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, new RegExp(`missing on this computer: ${missing}`));
  });
}

test("a host that cannot run a virtual machine gets a plain message naming what it lacks", () => {
  const cases: [Record<string, string>, Record<string, string>, RegExp][] = [
    [hostStubs("Linux", "riscv64"), {}, /x86_64 or arm64 computer, this one is riscv64/],
    [hostStubs("Linux", "x86_64"), { STRANGER_TRIAL_KVM_DEVICE: "/nonexistent/kvm" }, /needs KVM: \/nonexistent\/kvm is missing/],
    [{ ...hostStubs("Darwin", "arm64"), sysctl: "echo 0" }, {}, /needs Hypervisor\.framework/],
    [hostStubs("FreeBSD", "x86_64"), {}, /Linux, macOS or Windows computer, this one is FreeBSD/],
    [hostStubs("MINGW64_NT-10.0", "x86_64"), {}, /missing on this computer: wsl\.exe .*wsl --install/],
  ];
  for (const [stubs, env, message] of cases) {
    const bin = stubDir(stubs);
    const run = runLinuxTrial(bin, env);
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, message);
  }
});
