// The kitchen's git, in the clone and in its own worktrees of it (#5078): nothing a configuration names is started.
// Each witness first shows that plain git would set it off.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { gitCli } from "../src/worktree-git.ts";
import { ENV_GIT } from "./outils.ts";

const env = { ...ENV_GIT };
// Only Windows may not start these programs from plain git; elsewhere, a witness that stays silent is a broken test.
const silent = (c: TestContext, started: boolean, what: string) => { if (!started && process.platform !== "win32") assert.fail(`plain git started no ${what}`); if (!started) c.skip(`skipped on win32: plain git started no ${what}`); return !started; };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();
// On Windows, the `.git` file of a worktree is hidden, and a hidden file cannot be written over: it is made again.
const rewrite = (file: string, content: string | Buffer) => { rmSync(file, { force: true }); writeFileSync(file, content); };
const slashes = (path: string) => path.replaceAll("\\", "/");

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "worktree-git-")));
  const origin = join(root, "origin.git"), clone = join(root, "clone"), wt = join(root, "wt", "1-github"), witness = join(root, "witness"), program = join(root, "program.sh");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "worktree", "add", "-q", "-b", "cook/1-github", wt, "HEAD");
  writeFileSync(program, `#!/bin/sh\ntouch '${slashes(witness)}'\ncat\n`, { mode: 0o755 });
  // Did it start the program? Forgets the witness for the next look.
  const started = () => { const was = existsSync(witness); rmSync(witness, { force: true }); return was; };
  return { root, origin, clone, wt, program: slashes(program), started, git: gitCli(env, clone) };
}

test("no hook and no file watcher is started, in the clone or in a worktree of the kitchen", async (c) => {
  const t = setup();
  const hooks = join(t.root, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "post-checkout"), `#!/bin/sh\n'${t.program}' </dev/null\n`, { mode: 0o755 });
  writeFileSync(join(hooks, "post-commit"), `#!/bin/sh\n'${t.program}' </dev/null\n`, { mode: 0o755 });
  sh(t.clone, "config", "core.hooksPath", slashes(hooks));
  sh(t.clone, "config", "core.fsmonitor", t.program);
  sh(t.wt, "commit", "-q", "--allow-empty", "-m", "control");
  if (silent(c, t.started(), "hook")) return;
  await t.git(t.wt, ["status", "--porcelain"]);
  await t.git(t.wt, ["commit", "--quiet", "--allow-empty", "--no-verify", "-m", "x"]);
  await t.git(t.clone, ["worktree", "add", "--force", "--detach", join(t.root, "wt", "epic-1"), "HEAD"]);
  await t.git(t.clone, ["status", "--porcelain"]);
  assert.equal(t.started(), false);
});

test("a global option before the command changes nothing: a moved submodule is read the same way", async () => {
  const t = setup();
  const record = (commit: string) => { sh(t.clone, "update-index", "--add", "--cacheinfo", `160000,${commit},sub`); sh(t.clone, "commit", "-qm", commit); };
  writeFileSync(join(t.clone, ".gitmodules"), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = all\n');
  sh(t.clone, "add", "-A");
  record("1".repeat(40)); record("2".repeat(40));
  assert.equal((await t.git(t.clone, ["diff", "--name-only", "HEAD~1", "HEAD"])).trim(), "sub");
  assert.equal((await t.git(t.clone, ["--literal-pathspecs", "diff", "--name-only", "HEAD~1", "HEAD"])).trim(), "sub");
});


test("a clone whose `.git` is elsewhere runs git in its worktrees", async () => {
  const t = setup();
  const separate = join(t.root, "separate"), clone = join(t.root, "clone2"), wt = join(t.root, "wt", "3-github");
  sh(t.root, "clone", "-q", "--separate-git-dir", separate, t.origin, clone);
  sh(clone, "worktree", "add", "-q", "-b", "cook/3-github", wt, "HEAD");
  assert.equal((await gitCli(env, clone)(wt, ["rev-parse", "HEAD"])).trim(), sh(clone, "rev-parse", "HEAD"));
});

