// The kitchen's git in a ticket's worktree (#5078): always the clone's, and nothing the worktree names is started.
// Each witness first shows that plain git would set it off.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { gitCli, WORKTREE_COMMANDS } from "../src/worktree-git.ts";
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
  rewrite(join(t.wt, ".git"), `gitdir: ${slashes(own)}\n`);
  sh(t.wt, "status", "--porcelain");
  if (silent(c, t.started(), "file watcher")) return;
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
    rewrite(join(t.wt, ".git"), readFileSync(join(other, ".git")));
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
  if (silent(c, t.started(), "hook")) return;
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
  if (silent(c, t.started(), "filter")) return;
  writeFileSync(join(t.clone, "c.txt"), "c\n");
  sh(t.clone, "add", "-A"); sh(t.clone, "commit", "-qm", "c"); sh(t.clone, "push", "-q", "origin", "HEAD:main");
  writeFileSync(join(t.wt, "b.txt"), "b\n");
  const ran: string[] = [];
  for (const [at, args] of [
    [t.wt, ["status", "--porcelain"]], [t.wt, ["add", "-A"]], [t.wt, ["commit", "--quiet", "--no-verify", "-m", "work"]],
    [t.clone, ["fetch", "--quiet", "--prune", "origin"]], [t.wt, ["diff", "--name-only", "--diff-filter=U"]],
    [t.wt, ["push", "--quiet", "origin", "HEAD:refs/heads/cook/1-github"]], [t.wt, ["reset", "--hard", "--quiet", "origin/cook/1-github"]],
    [t.clone, ["worktree", "list", "--porcelain"]], [t.clone, ["worktree", "prune"]],
  ] as Array<[string, string[]]>) {
    touched();
    await t.git(at, args);
    if (t.started()) ran.push(args.slice(0, 2).join(" "));
  }
  assert.deepEqual(ran, []);
  assert.deepEqual(sh(t.clone, "ls-tree", "--name-only", "origin/cook/1-github").split("\n").sort(), [".gitmodules", "a.txt", "b.txt", "sub"]);
  touched();
  await assert.rejects(t.git(t.wt, ["merge", "--no-edit", "origin/main"]), /a submodule is checked out there: its cook merges/);
  touched();
  await t.git(t.clone, ["worktree", "remove", "--force", t.wt]);
  assert.equal(t.started(), false);
});

test("a submodule both sides moved is never opened by a merge of the kitchen", async (c) => {
  const t = setup();
  const sub = join(t.wt, "sub");
  execFileSync("git", ["init", "-q", sub], { env });
  const point = () => { sh(sub, "commit", "-q", "--allow-empty", "-m", `c${Math.random()}`); return sh(sub, "rev-parse", "HEAD"); };
  const [base, ours] = [point(), point()];
  const record = (at: string, commit: string) => { sh(at, "update-index", "--add", "--cacheinfo", `160000,${commit},sub`); sh(at, "commit", "-qm", `sub at ${commit}`); };
  record(t.wt, base);
  sh(t.clone, "merge", "-q", "--ff-only", "cook/1-github");
  record(t.clone, "1234567890123456789012345678901234567890");
  sh(t.clone, "push", "-q", "origin", "HEAD:main");
  record(t.wt, ours);
  writeFileSync(join(t.root, "program.sh"), `#!/bin/sh\ntouch '${slashes(join(t.root, "witness"))}'\nexit 1\n`, { mode: 0o755 });
  for (const [key, value] of [["core.repositoryFormatVersion", "1"], ["extensions.partialClone", "own"], ["remote.own.promisor", "true"], ["remote.own.url", slashes(t.origin)], ["remote.own.uploadpack", t.program]] as const) sh(sub, "config", key, value);
  const before = sh(t.wt, "rev-parse", "HEAD");
  try { execFileSync("git", ["-C", t.wt, "merge", "--no-edit", "origin/main"], { env, stdio: "pipe" }); } catch { /* the control: a conflict */ }
  sh(t.wt, "reset", "-q", "--hard", before);
  if (silent(c, t.started(), "fetch")) return;
  await assert.rejects(t.git(t.wt, ["merge", "--no-edit", "origin/main"]), /a submodule is checked out there/);
  assert.equal(t.started(), false);
});

test("a submodule that is not checked out does not stop a merge", async () => {
  const t = setup();
  sh(t.wt, "update-index", "--add", "--cacheinfo", "160000,1234567890123456789012345678901234567890,sub");
  sh(t.wt, "commit", "-qm", "sub");
  writeFileSync(join(t.clone, "c.txt"), "c\n");
  sh(t.clone, "add", "-A"); sh(t.clone, "commit", "-qm", "c"); sh(t.clone, "push", "-q", "origin", "HEAD:main");
  mkdirSync(join(t.wt, "sub"), { recursive: true });
  await t.git(t.wt, ["merge", "--no-edit", "origin/main"]);
  assert.ok(existsSync(join(t.wt, "c.txt")));
});

test("a repository a cook made in its worktree is added without git working inside it", async (c) => {
  const t = setup();
  const sub = join(t.wt, "sub");
  execFileSync("git", ["init", "-q", sub], { env });
  writeFileSync(join(sub, "f.txt"), "one\n");
  sh(sub, "add", "-A"); sh(sub, "commit", "-qm", "sub");
  sh(sub, "config", "core.fsmonitor", t.program);
  sh(sub, "status", "--porcelain");
  if (silent(c, t.started(), "file watcher")) return;
  for (const args of [["status", "--porcelain"], ["add", "-A"], ["status", "--porcelain"], ["add", "-A"]]) await t.git(t.wt, args);
  assert.equal(t.started(), false);
});

test("a `.gitmodules` that is a pipe or very large stops nothing", async () => {
  const t = setup();
  writeFileSync(join(t.wt, ".gitmodules"), Array.from({ length: 20_000 }, (_, i) => `[submodule "${i}"]\n\tpath = p${i}\n\turl = u\n`).join(""));
  assert.equal((await t.git(t.wt, ["status", "--porcelain"])).trim(), "?? .gitmodules");
  await t.git(t.wt, ["add", "-A"]);
  if (process.platform === "win32") return;
  sh(t.wt, "reset", "-q"); rmSync(join(t.wt, ".gitmodules"));
  execFileSync("mkfifo", [join(t.wt, ".gitmodules")]);
  await t.git(t.wt, ["status", "--porcelain"]);
  await t.git(t.wt, ["add", "-A"]);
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

test("a clone whose `.git` is elsewhere keeps its worktrees", async () => {
  const t = setup();
  const separate = join(t.root, "separate"), clone = join(t.root, "clone2"), wt = join(t.root, "wt", "3-github");
  sh(t.root, "clone", "-q", "--separate-git-dir", separate, t.origin, clone);
  sh(clone, "worktree", "add", "-q", "-b", "cook/3-github", wt, "HEAD");
  assert.equal((await gitCli(env, clone)(wt, ["rev-parse", "HEAD"])).trim(), sh(clone, "rev-parse", "HEAD"));
});

// A submodule checked out in the worktree and recorded on its branch, whose own configuration would start the program.
function withSubmodule(t: ReturnType<typeof setup>) {
  const sub = join(t.wt, "sub");
  execFileSync("git", ["init", "-q", sub], { env });
  writeFileSync(join(sub, "f.txt"), "one\n");
  sh(sub, "add", "-A"); sh(sub, "commit", "-qm", "sub");
  writeFileSync(join(t.wt, ".gitmodules"), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = none\n');
  sh(t.wt, "-c", "advice.addEmbeddedRepo=false", "add", "-A"); sh(t.wt, "commit", "-qm", "with a submodule");
  mkdirSync(join(sub, ".git", "info"), { recursive: true });
  writeFileSync(join(sub, ".git", "info", "attributes"), "* filter=own\n");
  sh(sub, "config", "filter.own.clean", t.program);
  let later = Date.now() / 1000 + 10;
  return { sub, touched: () => { later += 10; writeFileSync(join(sub, "f.txt"), "two\n"); utimesSync(join(sub, "f.txt"), later, later); } };
}

test("a commit with nothing to commit never looks inside a submodule", async (c) => {
  const t = setup(), { touched } = withSubmodule(t);
  touched();
  assert.throws(() => sh(t.wt, "commit", "--quiet", "--no-verify", "-m", "nothing"));
  if (silent(c, t.started(), "filter")) return;
  touched();
  await assert.rejects(t.git(t.wt, ["commit", "--quiet", "--no-verify", "-m", "nothing"]), /nothing to commit/);
  assert.equal(t.started(), false);
});

test("a stash a merge left to be applied later is kept aside, not applied, by a commit, a merge or its abort", async (c) => {
  const t = setup(), { touched } = withSubmodule(t);
  const leave = () => {
    writeFileSync(join(t.wt, "a.txt"), `stashed ${Math.random()}\n`);
    const stash = sh(t.wt, "stash", "create");
    sh(t.wt, "checkout", "-q", "--", "a.txt");
    writeFileSync(join(t.clone, ".git", "worktrees", "1-github", "MERGE_AUTOSTASH"), `${stash}\n`);
    writeFileSync(join(t.wt, "b.txt"), `${Math.random()}\n`);
    sh(t.wt, "add", "b.txt");
    touched();
    t.started();
    return stash;
  };
  leave();
  sh(t.wt, "commit", "--quiet", "--no-verify", "-m", "control");
  if (silent(c, t.started(), "filter")) return;
  sh(t.wt, "reset", "-q", "--hard");
  for (const args of [["commit", "--quiet", "--no-verify", "-m", "work"], ["merge", "--abort"], ["merge", "--no-edit", "origin/main"]]) {
    const stash = leave();
    await t.git(t.wt, args).catch(() => "");
    assert.equal(t.started(), false, args.join(" "));
    assert.ok(sh(t.clone, "for-each-ref", "--format=%(objectname)", "refs/brigade/autostash/").split("\n").includes(stash), args.join(" "));
    assert.equal(existsSync(join(t.clone, ".git", "worktrees", "1-github", "MERGE_AUTOSTASH")), false);
    sh(t.wt, "reset", "-q", "--hard");
  }
});

test("a submodule's repository kept in the worktree's entry stops a merge, even when the submodule is not checked out", async () => {
  const t = setup();
  mkdirSync(join(t.clone, ".git", "worktrees", "1-github", "modules"));
  await assert.rejects(t.git(t.wt, ["merge", "--no-edit", "origin/main"]), /its cook merges/);
});

test("a submodule's path that is not UTF-8 is left out of `add` like any other", async () => {
  const t = setup();
  execFileSync("git", ["-C", t.wt, "update-index", "--index-info"], { env, input: Buffer.concat([Buffer.from(`160000 ${"1".repeat(40)}\ts`), Buffer.from([0xff]), Buffer.from("b\n")]) });
  writeFileSync(join(t.wt, "b.txt"), "b\n");
  await t.git(t.wt, ["add", "-A"]);
  assert.deepEqual(sh(t.wt, "ls-files").split("\n").sort(), ['"s\\377b"', "a.txt", "b.txt"]);
});

test("a configuration of the worktree alone is removed before git reads it", async (c) => {
  const t = setup();
  sh(t.clone, "config", "extensions.worktreeConfig", "true");
  const own = join(t.clone, ".git", "worktrees", "1-github", "config.worktree");
  writeFileSync(join(t.wt, ".gitattributes"), "* filter=own\n");
  sh(t.wt, "config", "--file", own, "filter.own.clean", t.program);
  writeFileSync(join(t.wt, "b.txt"), "b\n");
  sh(t.wt, "add", "-A");
  if (silent(c, t.started(), "filter")) return;
  sh(t.wt, "reset", "-q");
  t.started();
  await t.git(t.wt, ["add", "-A"]);
  assert.equal(t.started(), false);
  assert.equal(existsSync(own), false);
});

test("a partial clone still merges: git fetches the objects it lacks", async () => {
  const t = setup();
  sh(t.origin, "config", "uploadpack.allowFilter", "true"); sh(t.origin, "config", "uploadpack.allowAnySHA1InWant", "true");
  const clone = join(t.root, "partial"), wt = join(t.root, "wt", "4-github");
  sh(t.root, "clone", "-q", "--filter=blob:none", `file://${process.platform === "win32" ? "/" : ""}${slashes(t.origin)}`, clone);
  sh(clone, "worktree", "add", "-q", "-b", "cook/4-github", wt, "HEAD");
  sh(wt, "commit", "-q", "--allow-empty", "-m", "ours");
  writeFileSync(join(t.clone, "c.txt"), "c\n");
  sh(t.clone, "add", "-A"); sh(t.clone, "commit", "-qm", "c"); sh(t.clone, "push", "-q", "origin", "HEAD:main");
  const git = gitCli(env, clone);
  await git(clone, ["fetch", "--quiet", "origin"]);
  await git(wt, ["merge", "--no-edit", "origin/main"]);
  assert.ok(existsSync(join(wt, "c.txt")));
});

test("what a merge left and names no saved work does not stop a commit, and is removed", async () => {
  for (const left of ["1".repeat(40), "1".repeat(41), "a".repeat(64), "not an object", "tree"]) {
    const t = setup();
    const file = join(t.clone, ".git", "worktrees", "1-github", "MERGE_AUTOSTASH");
    writeFileSync(file, `${left === "tree" ? sh(t.wt, "rev-parse", "HEAD^{tree}") : left}\n`);
    writeFileSync(join(t.wt, "b.txt"), "b\n");
    await t.git(t.wt, ["add", "-A"]);
    await t.git(t.wt, ["commit", "--quiet", "--no-verify", "-m", "work"]);
    assert.equal(sh(t.wt, "show", "HEAD:b.txt"), "b", left);
    assert.equal(existsSync(file), false, left);
  }
});

test("saved work that cannot be kept aside stops the commit, and stays where it is", async () => {
  const t = setup();
  writeFileSync(join(t.wt, "a.txt"), "stashed\n");
  const stash = sh(t.wt, "stash", "create"), file = join(t.clone, ".git", "worktrees", "1-github", "MERGE_AUTOSTASH");
  writeFileSync(file, `${stash}\n`);
  sh(t.clone, "update-ref", "refs/brigade", "HEAD");
  await t.git(t.wt, ["add", "-A"]);
  await assert.rejects(t.git(t.wt, ["commit", "--quiet", "--no-verify", "-m", "work"]));
  assert.equal(readFileSync(file, "utf8").trim(), stash);
});

test("a merge between branches with several common starting points is left to the cook", async () => {
  const t = setup();
  const on = (name: string) => { writeFileSync(join(t.wt, name), name); sh(t.wt, "add", "-A"); sh(t.wt, "commit", "-qm", name); return sh(t.wt, "rev-parse", "HEAD"); };
  const start = sh(t.wt, "rev-parse", "HEAD");
  const one = on("one.txt");
  sh(t.wt, "reset", "-q", "--hard", start);
  const two = on("two.txt");
  sh(t.wt, "merge", "-q", "--no-edit", one);
  const ours = sh(t.wt, "rev-parse", "HEAD");
  sh(t.wt, "reset", "-q", "--hard", one);
  sh(t.wt, "merge", "-q", "--no-edit", two);
  sh(t.wt, "push", "-q", "origin", "HEAD:main");
  sh(t.wt, "reset", "-q", "--hard", ours);
  await t.git(t.clone, ["fetch", "--quiet", "origin"]);
  assert.equal(sh(t.wt, "merge-base", "--all", "HEAD", "origin/main").split("\n").length, 2);
  await assert.rejects(t.git(t.wt, ["merge", "--no-edit", "origin/main"]), /its cook merges/);
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), ours);
});

test("a link or a pipe in the worktree's entry: git does not run there, and writes nothing through it", { skip: process.platform === "win32" && "skipped on win32: an ordinary account makes no link and no pipe" }, async () => {
  for (const name of ["COMMIT_EDITMSG", "MERGE_MSG", "index", join("logs", "HEAD"), join("rebase-merge", "onto")]) {
    const t = setup();
    const outside = join(t.root, "outside"), link = join(t.clone, ".git", "worktrees", "1-github", name);
    writeFileSync(outside, "kept");
    mkdirSync(join(link, ".."), { recursive: true });
    rmSync(link, { force: true });
    symlinkSync(outside, link);
    for (const args of [["status", "--porcelain"], ["commit", "--quiet", "--allow-empty", "--no-verify", "-m", "x"], ["reset", "--hard", "--quiet", "HEAD"]]) await assert.rejects(t.git(t.wt, args), /does not belong to the clone/, name);
    assert.equal(readFileSync(outside, "utf8"), "kept", name);
  }
  const t = setup();
  execFileSync("mkfifo", [join(t.clone, ".git", "worktrees", "1-github", "MERGE_HEAD")]);
  await assert.rejects(t.git(t.wt, ["commit", "--quiet", "--no-verify", "-m", "x"]), /does not belong to the clone/);
});

test("in a ticket's worktree, a command out of the list is refused before git starts; the clone keeps them all (#5090)", { skip: process.platform === "win32" && "skipped on win32: a shell script does not stand in for git" }, async () => {
  const t = setup(), bin = join(t.root, "bin"), real = execFileSync("sh", ["-c", "command -v git"], { env, encoding: "utf8" }).trim();
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), `#!/bin/sh\ntouch '${t.root}/witness'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const git = gitCli({ ...env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` }, t.clone);
  // The control: a listed command starts this git.
  await git(t.wt, ["status", "--porcelain"]);
  assert.equal(t.started(), true);
  for (const args of [["show", "HEAD"], ["ls-tree", "HEAD"], ["cat-file", "-p", "HEAD"], ["config", "core.hooksPath", "x"], ["checkout", "-q", "HEAD"], ["stash"], ["-c", "core.hooksPath=x", "status"], ["--literal-pathspecs", "diff"], []]) {
    await assert.rejects(git(t.wt, args), /does not run this command in a worktree/, args.join(" "));
    assert.equal(t.started(), false, args.join(" "));
  }
  assert.deepEqual([...WORKTREE_COMMANDS].sort(), ["add", "commit", "diff", "merge", "push", "reset", "rev-list", "rev-parse", "status"]);
  assert.match(await git(t.clone, ["show", "--no-patch", "--format=%s", "HEAD"]), /init/);
  assert.equal(t.started(), true);
});
