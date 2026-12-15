// A project's local copy, and Claude Code's session, read by the app (#4511).
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { openTheLocalCopy, sessionOfClaude } from "../src/account/local-copy.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const folder = (t: TestContext) => {
  const made = mkdtempSync(join(tmpdir(), "brigade-4511-"));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  return made;
};
// A stand-in program: a shell script that writes `output` and `errors`, and exits with `code`.
const program = (t: TestContext, body: string) => {
  const path = join(folder(t), "program");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};

describe("a project's local copy, and Claude Code's session, read by the app", { skip: WITHOUT_POSIX }, () => {
  const git = process.env.BRIGADE_GIT_BIN || "git";
  // A fake `gh` whose `repo clone <url> <dir>` makes a git clone of `acme/parade` in `<dir>`.
  const fakeGh = (t: TestContext) => program(t, `mkdir -p "$4" && cd "$4" && ${git} init -q && ${git} remote add origin "$3"`);

  test("a repository is cloned beside its place in the managed folder, then reopened without a second clone", async (t) => {
    const root = folder(t);
    const steps: string[] = [];
    const env = { ...process.env, BRIGADE_PROJECTS_DIR: root };
    const opened = await openTheLocalCopy({ repository: "acme/parade", gh: fakeGh(t), git, env, progres: ({ stage }) => void steps.push(stage) });
    assert.deepEqual(opened, { state: "open", project: "parade", repository: "acme/parade", folder: join(root, "parade"), cloned: true });
    assert.deepEqual(steps, ["looking", "cloning"]);
    assert.equal(existsSync(join(root, "parade.clonage")), false);
    const again = await openTheLocalCopy({ repository: "acme/parade", gh: "/nowhere/gh", git, env });
    assert.deepEqual(again, { state: "open", project: "parade", repository: "acme/parade", folder: join(root, "parade"), cloned: false });
  });

  test("a folder that holds something else is not cloned over; a missing `gh` and a refused clone are said", async (t) => {
    const root = folder(t);
    const env = { ...process.env, BRIGADE_PROJECTS_DIR: root };
    mkdirSync(join(root, "parade"));
    writeFileSync(join(root, "parade", "notes.txt"), "mine");
    const taken = await openTheLocalCopy({ repository: "acme/parade", gh: fakeGh(t), git, env });
    assert.ok(taken.state === "failed" && taken.cause === "folder-taken");
    const missing = await openTheLocalCopy({ repository: "acme/other", gh: join(root, "no-gh"), git, env });
    assert.ok(missing.state === "failed" && missing.cause === "gh-missing" && missing.link === "https://cli.github.com");
    const signedOut = program(t, "echo 'To get started with GitHub CLI, please run:  gh auth login' >&2\nexit 4");
    const refused = await openTheLocalCopy({ repository: "acme/third", gh: signedOut, git, env });
    assert.ok(refused.state === "failed" && refused.cause === "sign-in-required" && refused.action?.command.join(" ") === `${signedOut} auth login --hostname github.com --web --git-protocol https --scopes workflow`);
    assert.deepEqual((await openTheLocalCopy({ repository: "not a repository", gh: signedOut, git, env })).state, "failed");
  });

  test("Claude Code's session is its `loggedIn`, missing without `claude`, unknown when it says nothing clear", async (t) => {
    assert.equal(await sessionOfClaude(program(t, `echo '{"loggedIn": true}'`), process.env), "connectee");
    assert.equal(await sessionOfClaude(program(t, `echo '{"loggedIn": false}'\nexit 1`), process.env), "absente");
    assert.equal(await sessionOfClaude(program(t, "echo nonsense"), process.env), "inconnue");
    assert.equal(await sessionOfClaude(join(folder(t), "no-claude"), process.env), "introuvable");
  });
});
