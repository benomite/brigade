import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { WITHOUT_POSIX } from "./helpers/posix.ts";
import { playerInFile, stepOfBinding } from "../src/play.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const script = (path: string, body: string) => (writeFileSync(path, `#!/bin/sh\n${body}\n`), chmodSync(path, 0o755));

function projectWith(bindings: string[], files: Record<string, string> = {}, worktrees = "<parent of the repo>/repo-wt/<n>-<slug>") {
  const root = mkdtempSync(join(tmpdir(), "play-"));
  const dossier = join(root, "repo");
  mkdirSync(dossier);
  git(dossier, "init", "-q", "-b", "main");
  writeFileSync(join(dossier, "CLAUDE.md"), `${[`- **Worktrees** : \`${worktrees}\``, ...bindings].join("\n")}\n`);
  for (const [name, body] of Object.entries(files)) script(join(dossier, name), body);
  git(dossier, "add", "-A");
  git(dossier, "commit", "-q", "-m", "base");
  const player = playerInFile({ file: join(root, "played.json"), graceMs: 1500 });
  return { root, dossier, player, project: { nom: "p", dossier, base: "main" }, worktree: join(root, "repo-wt", "play") };
}

describe("launching the current build from the Play binding", { skip: WITHOUT_POSIX }, () => {
  test("a declared command runs in a fresh worktree of the base branch's head, after its setup, and the commit is kept", async () => {
    const { dossier, player, project, worktree } = projectWith(["- **Setup worktree** : `setup.sh <n> <WT>`", "- **Play** : `play.sh now`"], {
      "setup.sh": 'echo "$2" > setup-ran',
      "play.sh": 'echo "$PWD $1" > "$PWD/played"; sleep 30',
    });
    const done = await player.launch(project);
    assert.deepEqual(done, { launched: true, commit: git(dossier, "rev-parse", "main") });
    assert.equal(readFileSync(join(worktree, "setup-ran"), "utf8").trim(), worktree);
    assert.match(readFileSync(join(worktree, "played"), "utf8").trim(), /repo-wt\/play now$/);
    assert.equal(player.lastLaunched("p"), git(dossier, "rev-parse", "main"));
    assert.equal(player.lastLaunched("other"), null);
    const second = projectWith([], {});
    assert.equal(second.player.lastLaunched("p"), null);
  });

  test("a Worktrees binding without `<n>-<slug>` is refused and deletes nothing, not even the parent of the repo", { skip: WITHOUT_POSIX }, async () => {
    for (const binding of ["<parent of the repo>", "<parent of the repo>/repo-wt"]) {
      const { root, player, project } = projectWith(["- **Play** : `play.sh`"], { "play.sh": "sleep 30" }, binding);
      writeFileSync(join(root, "precious"), "kept");
      mkdirSync(join(root, "repo-wt"));
      writeFileSync(join(root, "repo-wt", "precious"), "kept");
      const result = await player.launch(project);
      assert.equal(result.launched, false);
      assert.match(result.launched ? "" : result.reason, /no usable Worktrees binding/);
      assert.ok(existsSync(join(root, "precious")) && existsSync(join(root, "repo-wt", "precious")) && existsSync(join(root, "repo", ".git")));
    }
  });

  test("a second launch replaces the first one's worktree with the new head", async () => {
    const { dossier, player, project, worktree } = projectWith(["- **Play** : `play.sh`"], { "play.sh": "sleep 30" });
    await player.launch(project);
    writeFileSync(join(dossier, "later"), "x");
    git(dossier, "add", "-A");
    git(dossier, "commit", "-q", "-m", "later");
    assert.equal(existsSync(join(worktree, "later")), false);
    const done = await player.launch(project);
    assert.deepEqual(done, { launched: true, commit: git(dossier, "rev-parse", "main") });
    assert.equal(existsSync(join(worktree, "later")), true);
  });

  test("each failure gives its one-line reason", async () => {
    const none = projectWith([]);
    assert.match(((await none.player.launch(none.project)) as { reason: string }).reason, /no Play binding/);
    const noSetup = projectWith(["- **Setup worktree** : `setup.sh`", "- **Play** : `play.sh`"], { "setup.sh": "echo no dependency >&2; exit 3", "play.sh": "sleep 30" });
    assert.match(((await noSetup.player.launch(noSetup.project)) as { reason: string }).reason, /setup failed: no dependency/);
    const exits = projectWith(["- **Play** : `play.sh`"], { "play.sh": "exit 4" });
    assert.match(((await exits.player.launch(exits.project)) as { reason: string }).reason, /exited with code 4/);
    assert.equal(exits.player.lastLaunched("p"), null);
    const noBase = projectWith(["- **Play** : `play.sh`"]);
    assert.match(((await noBase.player.launch({ ...noBase.project, base: "nothing" })) as { reason: string }).reason, /not in the project's clone/);
  });

  test("a refused command (absolute, `..`) is never run", async () => {
    for (const command of ["/bin/sh -c x", "../escape.sh", "play.sh ../x"]) {
      const { root, player, project, worktree } = projectWith([`- **Play** : \`${command}\``], { "play.sh": "touch ran" });
      const done = await player.launch(project);
      assert.equal(done.launched, false);
      assert.match((done as { reason: string }).reason, /refused/);
      assert.equal(existsSync(worktree), false);
      assert.equal(existsSync(join(root, "escape.sh")), false);
    }
    assert.deepEqual(stepOfBinding("- **Play** : `play.sh a`", "Play"), { step: { program: "play.sh", args: ["a"] } });
  });
});
