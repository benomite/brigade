// The kitchen's git in a ticket's worktree (#5078): always the clone's, and nothing the worktree names is started.
// Each witness first shows that plain git would set it off; on a machine where it does not, the test says so and is skipped.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli, inClone } from "../src/worktree-git.ts";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();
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
  return { root, origin, clone, wt, program: slashes(program), started, git: inClone(clone, gitCli(env)) };
}

test("in a ticket's worktree, the usual commands work", async () => {
  const t = setup();
  writeFileSync(join(t.wt, "b.txt"), "b\n");
  assert.equal((await t.git(t.wt, ["status", "--porcelain"])).trim(), "?? b.txt");
  await t.git(t.wt, ["add", "-A"]);
  await t.git(t.wt, ["commit", "--quiet", "--no-verify", "-m", "b"]);
  writeFileSync(join(t.clone, "c.txt"), "c\n");
  sh(t.clone, "add", "-A"); sh(t.clone, "commit", "-qm", "c"); sh(t.clone, "push", "-q", "origin", "HEAD:main");
  await t.git(t.clone, ["fetch", "--quiet", "--prune", "origin"]);
  await t.git(t.wt, ["merge", "--no-edit", "origin/main"]);
  await t.git(t.wt, ["push", "--quiet", "origin", "HEAD:refs/heads/cook/1-github"]);
  assert.equal(sh(t.clone, "ls-tree", "--name-only", "refs/remotes/origin/cook/1-github"), "a.txt\nb.txt\nc.txt");
  await t.git(t.wt, ["reset", "--hard", "--quiet", "origin/main"]);
  assert.equal((await t.git(t.wt, ["rev-parse", "HEAD"])).trim(), sh(t.clone, "rev-parse", "origin/main"));
});

test("a worktree whose `.git` file names another repository: git does not run there", async (c) => {
  const t = setup();
  const own = join(t.wt, "own");
  execFileSync("git", ["init", "-q", "--bare", own], { env });
  for (const [key, value] of [["core.bare", "false"], ["core.fsmonitor", t.program]] as const) sh(own, "config", "--file", join(own, "config"), key, value);
  writeFileSync(join(t.wt, ".git"), `gitdir: ${slashes(own)}\n`);
  sh(t.wt, "status", "--porcelain");
  if (!t.started()) return c.skip("plain git starts no file watcher on this machine");
  await assert.rejects(t.git(t.wt, ["status", "--porcelain"]), /does not belong to the clone/);
  assert.equal(t.started(), false);
});

test("a worktree whose `.git` is missing, a folder or a link, or names another ticket's entry: git does not run there", async () => {
  const refused = async (change: (t: ReturnType<typeof setup>) => void) => {
    const t = setup();
    change(t);
    await assert.rejects(t.git(t.wt, ["rev-parse", "HEAD"]), /does not belong to the clone/);
  };
  await refused((t) => rmSync(join(t.wt, ".git")));
  await refused((t) => { rmSync(join(t.wt, ".git")); sh(t.wt, "init", "-q"); });
  await refused((t) => {
    const other = join(t.root, "wt", "2-github");
    sh(t.clone, "worktree", "add", "-q", "-b", "cook/2-github", other, "HEAD");
    writeFileSync(join(t.wt, ".git"), readFileSync(join(other, ".git")));
  });
  if (process.platform !== "win32") await refused((t) => { renameSync(join(t.wt, ".git"), join(t.wt, "kept")); symlinkSync("kept", join(t.wt, ".git")); });
});

test("a worktree whose entry names another common folder: git does not run there", async () => {
  const t = setup();
  const other = join(t.root, "other");
  execFileSync("git", ["init", "-q", other], { env });
  writeFileSync(join(t.clone, ".git", "worktrees", "1-github", "commondir"), `${slashes(join(other, ".git"))}\n`);
  await assert.rejects(t.git(t.wt, ["rev-parse", "HEAD"]), /does not belong to the clone/);
});

test("no hook and no file watcher is started, in the clone or in a worktree", async (c) => {
  const t = setup();
  const hooks = join(t.root, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "post-checkout"), `#!/bin/sh\n'${t.program}' </dev/null\n`, { mode: 0o755 });
  writeFileSync(join(hooks, "post-commit"), `#!/bin/sh\n'${t.program}' </dev/null\n`, { mode: 0o755 });
  sh(t.clone, "config", "core.hooksPath", slashes(hooks));
  sh(t.clone, "config", "core.fsmonitor", t.program);
  sh(t.wt, "commit", "-q", "--allow-empty", "-m", "control");
  if (!t.started()) return c.skip("plain git starts no hook on this machine");
  await t.git(t.wt, ["status", "--porcelain"]);
  await t.git(t.wt, ["commit", "--quiet", "--allow-empty", "--no-verify", "-m", "x"]);
  await t.git(t.clone, ["worktree", "add", "--force", "--detach", join(t.root, "wt", "epic-1"), "HEAD"]);
  await t.git(t.clone, ["status", "--porcelain"]);
  assert.equal(t.started(), false);
});

test("git never works inside a submodule, whatever `.gitmodules` asks, and the rest of the work is kept", async (c) => {
  const t = setup();
  const sub = join(t.wt, "sub");
  execFileSync("git", ["init", "-q", sub], { env });
  writeFileSync(join(sub, "f.txt"), "one\n");
  sh(sub, "add", "-A"); sh(sub, "commit", "-qm", "sub");
  writeFileSync(join(t.wt, ".gitmodules"), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = none\n');
  sh(t.wt, "-c", "advice.addEmbeddedRepo=false", "add", "-A"); sh(t.wt, "commit", "-qm", "with a submodule");
  sh(t.wt, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  writeFileSync(join(sub, ".git", "info", "attributes"), "* filter=own\n");
  sh(sub, "config", "filter.own.clean", t.program);
  // A file that may have changed, with the same size: git reads it again through the filter.
  let later = Date.now() / 1000 + 10;
  const touched = () => { later += 10; writeFileSync(join(sub, "f.txt"), "two\n"); utimesSync(join(sub, "f.txt"), later, later); };
  touched();
  sh(t.wt, "status", "--porcelain");
  if (!t.started()) return c.skip("plain git starts no filter on this machine");
  writeFileSync(join(t.clone, "c.txt"), "c\n");
  sh(t.clone, "add", "-A"); sh(t.clone, "commit", "-qm", "c"); sh(t.clone, "push", "-q", "origin", "HEAD:main");
  writeFileSync(join(t.wt, "b.txt"), "b\n");
  const ran: string[] = [];
  for (const [at, args] of [
    [t.wt, ["status", "--porcelain"]], [t.wt, ["add", "-A"]], [t.wt, ["commit", "--quiet", "--no-verify", "-m", "work"]],
    [t.clone, ["fetch", "--quiet", "--prune", "origin"]], [t.wt, ["merge", "--no-edit", "origin/main"]], [t.wt, ["diff", "--name-only", "--diff-filter=U"]],
    [t.wt, ["push", "--quiet", "origin", "HEAD:refs/heads/cook/1-github"]], [t.wt, ["reset", "--hard", "--quiet", "origin/cook/1-github"]],
    [t.clone, ["worktree", "list", "--porcelain"]], [t.clone, ["worktree", "prune"]],
  ] as Array<[string, string[]]>) {
    touched();
    await t.git(at, args);
    if (t.started()) ran.push(args.slice(0, 2).join(" "));
  }
  assert.deepEqual(ran, []);
  assert.deepEqual(sh(t.clone, "ls-tree", "--name-only", "origin/cook/1-github").split("\n").sort(), [".gitmodules", "a.txt", "b.txt", "c.txt", "sub"]);
  touched();
  await t.git(t.clone, ["worktree", "remove", "--force", t.wt]);
  assert.equal(t.started(), false);
});
