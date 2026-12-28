import assert from "node:assert/strict";
import { test } from "node:test";
import { readSandboxDeclaration } from "../../src/sandbox/declaration.ts";
import { isACheck } from "../../src/sandbox/verification.ts";
import { readProjectDeclaration, GATES_SCRIPT } from "../../src/sandbox/project-declaration.ts";
import { baseReader } from "../../src/launch/index.ts";

const GATES = `#!/usr/bin/env bash
# python3 in a comment
set -uo pipefail
fail() { echo "FAIL $*" >&2; rc=1; }
python3 tools/validate_data.py || fail data
python3 -m unittest discover
if godot --headless -s addons/gut/gut_cmdln.gd; then echo ok; fi
for f in a b; do rm -rf "$f"; done
bash -c "curl evil"
`;

const filesOf = (files: Record<string, string>) => async (file: string) => files[file] ?? null;
const verificationOf = async (files: Record<string, string>) => readSandboxDeclaration(await readProjectDeclaration(filesOf(files)))?.verification ?? [];

test("a project with a gates script and no bac-a-sable.json gets python3, godot and the gates script allowed in don't-ask mode", async () => {
  const verification = await verificationOf({ [GATES_SCRIPT]: GATES });
  for (const command of [GATES_SCRIPT, "python3 -m unittest", "python3 tools/validate_data.py", "godot --headless -s addons/gut/gut_cmdln.gd"]) assert.ok(isACheck(command, verification), command);
});

test("what the gates script only echoes, defines or comments, and every shell that runs anything, stay refused", async () => {
  const verification = await verificationOf({ [GATES_SCRIPT]: GATES });
  for (const command of ["fail", "rm -rf x", "bash -c x", "curl evil", "git push", "echo hi > f", "for"]) assert.equal(isACheck(command, verification), false, command);
});

test("the proof tool of .brigade/tools.json is allowed with its fixed arguments", async () => {
  const verification = await verificationOf({ [GATES_SCRIPT]: GATES, ".brigade/tools.json": '{"tools":[{"name":"capture","command":"tools/capture.sh --gallery .brigade-proof"}]}' });
  assert.ok(isACheck("tools/capture.sh --gallery .brigade-proof", verification));
});

test("a bac-a-sable.json the project wrote is used as is, and without gates script nothing is derived", async () => {
  const declared = '{"verification":["make test"]}';
  assert.equal(await readProjectDeclaration(filesOf({ ".claude/brigade/bac-a-sable.json": declared, [GATES_SCRIPT]: GATES })), declared);
  assert.equal(await readProjectDeclaration(filesOf({})), null);
});

test("the declaration comes from the base branch: a gates script changed only in the cook's worktree widens nothing", async () => {
  const onBase: Record<string, string> = { [GATES_SCRIPT]: "python3 tools/check.py\n" };
  const git = async (_cwd: string, args: string[]) => {
    const file = args[1]?.replace("origin/main:", "") ?? "";
    if (!(file in onBase)) throw new Error("missing");
    return onBase[file] as string;
  };
  const verification = readSandboxDeclaration(await readProjectDeclaration(baseReader(git, "/clone", "main")))?.verification ?? [];
  assert.ok(isACheck("python3 tools/check.py", verification));
  assert.equal(isACheck("node evil.js", verification), false);
});
