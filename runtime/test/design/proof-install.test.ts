// The pass's tool runs in a folder it has just made, which has no `node_modules` (#5981): the dependencies are installed first, outside the enclosure, never with a script.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { proofRun } from "../../src/bac-a-sable/proof-run.ts";
import { PROOF_DIR } from "../../src/design/proof.ts";

const script = (path: string, body: string) => { writeFileSync(path, `#!/bin/sh\n${body}\n`); chmodSync(path, 0o755); };

function setup() {
  const root = mkdtempSync(join(tmpdir(), "proof-install-")), clone = join(root, "clone"), folder = join(root, "wt", "base-1");
  mkdirSync(join(clone, "objects"), { recursive: true });
  mkdirSync(join(folder, "scripts", "tool"), { recursive: true });
  mkdirSync(join(folder, "app"), { recursive: true });
  for (const dir of ["scripts/tool", "app"]) writeFileSync(join(folder, dir, "package-lock.json"), `{"lock":"${dir}"}`);
  const log = join(root, "log");
  // The enclosure: runs what follows `--`. The npm: records its arguments and the proxy it was given, and makes node_modules.
  script(join(root, "bwrap"), `echo "tool" >> ${log}; while [ "$1" != "--" ]; do shift; done; shift; exec "$@"`);
  script(join(root, "npm"), `echo "npm $* proxy=$HTTPS_PROXY" >> ${log}; prefix=; while [ $# -gt 0 ]; do [ "$1" = "--prefix" ] && prefix=$2; shift; done; mkdir -p "$prefix/node_modules"`);
  // The tool fails unless its dependencies are already there when it runs.
  script(join(folder, "scripts", "tool", "outil.sh"), `cd "$BRIGADE_WORKTREE"; [ -d scripts/tool/node_modules ] && [ -d app/node_modules ] || { echo "no node_modules" >&2; exit 3; }; mkdir -p "$3"; echo png > "$3/a.png"`);
  const env = { PATH: process.env.PATH, BRIGADE_SANDBOX_BIN: join(root, "bwrap"), BRIGADE_NPM_BIN: join(root, "npm") };
  const tool = { name: "capture", command: "scripts/tool/outil.sh capture", hosts: [], capability: "navigateur-headless" };
  return { clone, folder, log, env, tool, run: proofRun(clone, env, "linux") };
}

test("a folder with no node_modules: the dependencies are installed, without scripts and through the gate, before the tool runs", async () => {
  const s = setup(), npm = { name: "npm-install", command: ".claude/brigade/worktree-setup.sh", hosts: ["registry.npmjs.org"] };
  assert.equal(await s.run(s.folder, s.tool, npm), null);
  const lines = readFileSync(s.log, "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0] as string, /^npm ci --ignore-scripts .*--prefix \S+\/scripts\/tool proxy=http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(lines[1] as string, /^npm ci --ignore-scripts .*--prefix \S+\/app proxy=/);
  assert.equal(lines[2], "tool");
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
  // Already installed for this lockfile: nothing is installed again.
  assert.equal(await s.run(s.folder, s.tool, npm), null);
  assert.equal(readFileSync(s.log, "utf8").trim().split("\n").filter((line) => line.startsWith("npm")).length, 2);
});

test("no npm-install tool declared: the pass says why and the tool does not run", async () => {
  const s = setup();
  const said = await s.run(s.folder, s.tool, undefined);
  assert.match(said as string, /declares no `npm-install` tool/);
  assert.equal(existsSync(s.log), false);
});

test("an install that fails says so, and the tool does not run", async () => {
  const s = setup();
  script(join(s.folder, "..", "..", "npm"), `echo "E404 not found" >&2; exit 1`);
  const said = await s.run(s.folder, s.tool, { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] });
  assert.match(said as string, /installing the dependencies of scripts\/tool failed: npm exited with 1: E404/);
  assert.equal(existsSync(s.log), false);
});
