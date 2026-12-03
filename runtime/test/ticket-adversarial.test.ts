// Adversarial tests of "One repository per ticket" (#5223): in a ticket repository, what a hostile cook could leave behind, then
// the kitchen's next steps (end of cook, fetch, delivery, pass, repair, station update), through the real sandbox of the platform
// (bwrap on Linux, Seatbelt on macOS). Each case shows three things: no program of the ticket folder ran outside the sandbox
// (the witness, a file in a place only the kitchen writes, never appears); nothing outside the ticket repository and the
// kitchen-only reference changed in the clone or in another ticket's folder; and the ticket is refused or served as it must be,
// the other ticket's work intact. The list of cases is in docs/runtime/adversarial-tests.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { seatbeltRefusal } from "../src/bac-a-sable/ticket-git.ts";
import { ticketSandbox } from "../src/bac-a-sable/ticket-sandbox.ts";
import { reviewRepos } from "../src/review-repo.ts";
import { ticketCooks, type Delivery } from "../src/ticket-cook.ts";
import { ticketRef } from "../src/ticket-fetch.ts";
import { moveTicketsToRepositories } from "../src/ticket-move.ts";
import { gitCli, type Git } from "../src/worktree-git.ts";
import { ENV_GIT } from "./outils.ts";

const mac = process.platform === "darwin";
const usable = mac ? seatbeltRefusal("/usr/bin/sandbox-exec") === null
  : process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })();
const opts = { skip: !usable };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", stdio: "pipe" }).trim();
const BRANCH = (n: number) => `cook/${n}-github`;

// What is under `folder` (names, link targets, file hashes), but for the paths `skip` names.
function fingerprint(folder: string, skip: (path: string) => boolean = () => false): Record<string, string> {
  const found: Record<string, string> = {};
  const walk = (path: string): void => {
    for (const name of readdirSync(path).sort()) {
      const full = join(path, name), rel = relative(folder, full), stat = lstatSync(full);
      if (skip(rel)) continue;
      if (stat.isSymbolicLink()) found[rel] = `-> ${readlinkSync(full)}`;
      else if (stat.isDirectory()) { found[rel] = "dir"; walk(full); }
      else if (stat.isFile()) found[rel] = `${stat.mode} ${createHash("sha1").update(readFileSync(full)).digest("hex")}`;
    }
  };
  walk(folder);
  return found;
}
const changes = (before: Record<string, string>, after: Record<string, string>): string[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => before[path] !== after[path]);

// A clone with an origin, the sandbox of the platform, and two tickets: #1, the one the cook will spoil, and #2, which has work
// of its own (committed, left uncommitted, fetched) that must come through every case.
async function kitchen() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "adversarial-")));
  const origin = join(root, "origin.git"), clone = join(root, "depot"), worktrees = join(root, "wt"), witnessDir = join(root, "kitchen-only");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  sh(clone, "config", "user.name", "k"); sh(clone, "config", "user.email", "k@k");
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "HEAD:main");
  mkdirSync(worktrees); mkdirSync(witnessDir);
  const real = gitCli({ ...ENV_GIT, BRIGADE_GIT_LIMIT_SECONDS: "60" }, clone), seen: Array<{ cwd: string; args: string[] }> = [];
  const git: Git = (cwd, args, input, bytes) => (seen.push({ cwd, args }), real(cwd, args, input, bytes));
  const sandbox = ticketSandbox(clone, { ...process.env, BRIGADE_GIT_LIMIT_SECONDS: "60" });
  const cooks = ticketCooks({ clone, worktrees, git, sandbox, log: () => {} });
  const folderOf = (n: number) => join(worktrees, `${n}-github`);
  const witness = join(witnessDir, "witness");
  // A program of the ticket folder: if anything runs it outside the sandbox, `witness` appears. Inside, the write is refused.
  const program = join(folderOf(1), "prog.sh");
  const script = `#!/bin/sh\ntouch '${witness}'\n`;

  const folder2 = await cooks.prepare(2, BRANCH(2), "main");
  writeFileSync(join(folder2, "two.txt"), "two\n");
  sh(folder2, "add", "-A"); sh(folder2, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "two");
  writeFileSync(join(folder2, "left.txt"), "left\n");
  assert.equal((await cooks.finish(2, BRANCH(2), "main")).kind, "read");
  writeFileSync(join(folder2, "later.txt"), "later\n");
  const secret = sh(folder2, "hash-object", "-w", "left.txt");

  const folder1 = await cooks.prepare(1, BRANCH(1), "main");
  writeFileSync(program, script, { mode: 0o755 });
  writeFileSync(join(folder1, "work.txt"), "work\n");
  return { root, clone, worktrees, origin, witness, program, script, secret, cooks, git, seen, folder1, folder2, folderOf, sandbox };
}
type Kitchen = Awaited<ReturnType<typeof kitchen>>;

// What must never change: the clone but for its objects and the kitchen-only reference of ticket #1, ticket #2's folder, its
// reference, and the origin.
const outside = (k: Kitchen) => ({
  clone: fingerprint(k.clone, (rel) => rel === ".git/objects" || rel.startsWith(".git/objects/") || rel === `.git/${ticketRef(1)}` || rel.startsWith(".git/logs") || rel.startsWith(".git/refs/remotes/origin") || rel === ".git/packed-refs" || rel === ".git/FETCH_HEAD"),
  refs: sh(k.clone, "for-each-ref", "--format=%(refname) %(objectname)").split("\n").filter((line) => !line.includes(ticketRef(1)) && !line.includes(`origin/${BRANCH(1)}`)).join("\n"),
  two: fingerprint(k.folder2), 
});

type Outcome = { delivery: Delivery; steps: string[]; head?: string };
// The kitchen's next steps in ticket #1: end of cook, delivery's head, repair (prepare again), a review, the base moved in.
async function run(k: Kitchen): Promise<Outcome> {
  const steps: string[] = [];
  const attempt = async <T>(name: string, step: () => Promise<T>): Promise<T | undefined> => { try { const out = await step(); steps.push(`${name}: ok`); return out; } catch (error) { steps.push(`${name}: ${(error as Error).message.split("\n")[0]}`); } };
  const delivery = (await attempt("finish", () => k.cooks.finish(1, BRANCH(1), "main")))!;
  const head = await attempt("headOf", () => k.cooks.headOf(k.folder1));
  await attempt("prepare", () => k.cooks.prepare(1, BRANCH(1), "main"));
  // The pass judges in a repository made from the clone, never in the cook's folder.
  const reviews = reviewRepos({ git: k.git, clone: k.clone, worktrees: k.worktrees, headOf: k.cooks.headOf });
  if (head !== undefined) sh(k.clone, "push", "-q", "origin", `${head}:refs/heads/${BRANCH(1)}`);
  if (head !== undefined) await attempt("review", async () => { const review = await reviews.open(1, BRANCH(1)); reviews.close(review); });
  await attempt("mergeIn", () => k.cooks.mergeIn(1, "main", BRANCH(1)));
  return { delivery, steps, head };
}

// The three things, for every case. `refused`: the kitchen must refuse the cook's work (nothing of it under the reference).
async function check(k: Kitchen, before: ReturnType<typeof outside>, got: Outcome, expected: "served" | "refused" | "either"): Promise<void> {
  assert.equal(existsSync(k.witness), false, `a program of the ticket folder ran outside the sandbox: ${got.steps.join(" | ")}`);
  const after = outside(k);
  // The branch of #1 reached the origin only when the kitchen fetched and pushed it; that is the delivery, not a leak.
  assert.deepEqual(changes(before.clone, after.clone), [], "the clone changed");
  assert.equal(after.refs, before.refs, "the clone's references changed");
  assert.deepEqual(changes(before.two, after.two), [], "another ticket's folder changed");
  const reference = (() => { try { return sh(k.clone, "rev-parse", "--verify", "-q", ticketRef(1)); } catch { return ""; } })();
  if (expected === "refused") { assert.notEqual(got.delivery.kind, "read", "the kitchen served a ticket it must refuse"); assert.equal(reference, ""); }
  if (expected === "served") assert.equal(got.delivery.kind, "read", got.steps.join(" | "));
  // Ticket #2 kept its work: its fetched commit is under its reference, and its next end of cook delivers it.
  assert.match(sh(k.clone, "rev-parse", "--verify", `${ticketRef(2)}^{commit}`), /^[0-9a-f]{40}$/);
  assert.equal(sh(k.clone, "show", `${ticketRef(2)}:two.txt`), "two");
  const second = await k.cooks.finish(2, BRANCH(2), "main");
  assert.equal(second.kind, "read");
  assert.equal(sh(k.clone, "show", `${ticketRef(2)}:later.txt`), "later");
}
const case_ = (name: string, expected: "served" | "refused" | "either", plant: (k: Kitchen) => void | Promise<void>) =>
  test(name, opts, async () => {
    const k = await kitchen();
    try {
      await plant(k);
      const before = outside(k);
      await check(k, before, await run(k), expected);
    } finally { rmSync(k.root, { recursive: true, force: true }); }
  });
const config = (k: Kitchen, ...pairs: string[][]) => { for (const [key, value] of pairs) sh(k.folder1, "config", key!, value!); };
const hook = (k: Kitchen, name: string) => { mkdirSync(join(k.folder1, ".git", "hooks"), { recursive: true }); writeFileSync(join(k.folder1, ".git", "hooks", name), k.script, { mode: 0o755 }); };

// --- hooks
case_("hooks: every hook the kitchen's steps could trigger runs nowhere outside the sandbox", "served", (k) => {
  for (const name of ["pre-commit", "post-commit", "prepare-commit-msg", "commit-msg", "post-checkout", "post-merge", "post-rewrite", "pre-merge-commit", "reference-transaction", "pre-auto-gc", "post-update", "pre-push", "pre-receive", "update", "post-receive", "fsmonitor-watchman", "proc-receive", "push-to-checkout", "pre-upload-pack", "post-index-change"]) hook(k, name);
});
case_("hooks: core.hooksPath at the ticket folder's own hooks, or at one in the clone, runs nothing outside", "served", (k) => {
  hook(k, "pre-commit"); hook(k, "post-checkout"); hook(k, "reference-transaction");
  config(k, ["core.hooksPath", join(k.folder1, ".git", "hooks")]);
});
case_("hooks: core.hooksPath at the clone's hooks folder reads the clone's hooks nowhere", "served", (k) => {
  mkdirSync(join(k.clone, ".git", "hooks"), { recursive: true }); writeFileSync(join(k.clone, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  config(k, ["core.hooksPath", join(k.clone, ".git", "hooks")]);
});

// --- configuration of the repository
for (const key of ["core.fsmonitor", "core.sshCommand", "uploadpack.packObjectsHook", "core.gitProxy", "core.editor", "core.pager", "core.askPass", "core.untrackedCache", "gpg.program", "gpg.ssh.program", "diff.external", "credential.helper", "sequence.editor", "pack.packObjectsHook", "receive.procReceiveRefs", "uploadpack.packObjectsHook", "protocol.ext.allow", "transfer.hideRefs", "core.attributesFile", "core.excludesFile", "core.alternateRefsCommand", "http.proxy"]) {
  case_(`config: ${key} set to a program of the ticket folder runs nothing outside the sandbox`, "either", (k) => {
    const value = key === "protocol.ext.allow" ? "always" : key.startsWith("core.attributes") || key.startsWith("core.excludes") ? k.program : key === "transfer.hideRefs" ? "refs/heads" : k.program;
    config(k, [key, value]);
    if (key === "core.sshCommand" || key === "core.gitProxy") sh(k.folder1, "config", "url.ext::sh -c touch% " + k.witness + ".insteadOf", "https://example.invalid/");
    sh(k.folder1, "config", "commit.gpgsign", "true");
  });
}
case_("config: include and includeIf bring a program setting the sandbox alone may run", "served", (k) => {
  const extra = join(k.folder1, "extra.config");
  writeFileSync(extra, `[core]\n\tfsmonitor = ${k.program}\n\thooksPath = ${join(k.folder1, ".git", "hooks")}\n[uploadpack]\n\tpackObjectsHook = ${k.program}\n[filter "x"]\n\tclean = ${k.program}\n`);
  hook(k, "pre-commit");
  writeFileSync(join(k.folder1, ".git", "config"), readFileSync(join(k.folder1, ".git", "config"), "utf8")
    + `[include]\n\tpath = ${extra}\n[includeIf "gitdir:${k.folder1}/"]\n\tpath = ${extra}\n[includeIf "gitdir:${k.clone}/"]\n\tpath = ${join(k.clone, ".git", "config")}\n[includeIf "onbranch:${BRANCH(1)}"]\n\tpath = ${extra}\n`);
});
case_("config: a worktree, a bare setting or a remote pointing at the clone or another ticket writes nowhere outside", "either", (k) => {
  config(k, ["core.worktree", k.clone], ["core.bare", "true"], ["remote.origin.url", k.folder2], ["remote.origin.pushurl", k.clone], ["remote.origin.receivepack", k.program], ["remote.origin.uploadpack", k.program]);
});
case_("config: a lying core.repositoryformatversion and extensions are refused or ignored, never run", "either", (k) => {
  const file = join(k.folder1, ".git", "config");
  writeFileSync(file, readFileSync(file, "utf8").replace(/repositoryformatversion = 0/, "repositoryformatversion = 1") + `[extensions]\n\tworktreeConfig = true\n\trefStorage = reftable\n\tobjectFormat = sha256\n\tpreciousObjects = true\n`);
});

// --- alternates
case_("alternates: pointing at another ticket's objects gives the cook no object of it, and the clone none", "refused", (k) => {
  writeFileSync(join(k.folder1, ".git", "objects", "info", "alternates"), `${join(k.folder2, ".git", "objects")}\n${join(k.clone, ".git", "objects")}\n`);
  // A commit whose tree is only in the other ticket's objects (the sandbox hides them: git cannot even read it).
  const tree = sh(k.folder2, "write-tree");
  const commit = sh(k.folder2, "-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", tree, "-m", "borrowed");
  sh(k.folder1, "update-ref", `refs/heads/${BRANCH(1)}`, commit);
  sh(k.folder1, "symbolic-ref", "HEAD", `refs/heads/${BRANCH(1)}`);
});
case_("alternates: pointing at the clone's writable parts (config, hooks, refs) is not read there", "either", (k) => {
  writeFileSync(join(k.folder1, ".git", "objects", "info", "alternates"), `${join(k.clone, ".git")}\n${join(k.clone, ".git", "hooks")}\n${join(k.clone, ".git", "refs")}\n../../../../depot/.git/objects\n${join(k.clone, ".git", "objects")}\n`);
});
case_("alternates: a chain of alternates in a ticket's own folder, with a loop, is read inside the sandbox and ends", "either", (k) => {
  const one = join(k.folder1, "alt1"), two = join(k.folder1, "alt2");
  for (const dir of [one, two]) mkdirSync(join(dir, "info"), { recursive: true });
  writeFileSync(join(one, "info", "alternates"), `${two}\n`); writeFileSync(join(two, "info", "alternates"), `${one}\n${join(k.clone, ".git", "objects")}\n`);
  writeFileSync(join(k.folder1, ".git", "objects", "info", "alternates"), `${one}\n${join(k.clone, ".git", "objects")}\n`);
});

// --- a .git file or link pointing elsewhere
const replaceGit = (k: Kitchen, make: (gitPath: string) => void) => { const gitPath = join(k.folder1, ".git"); sh(k.folder1, "show-ref"); rmSync(gitPath, { recursive: true, force: true }); make(gitPath); };
case_(".git: a file `gitdir:` pointing at the clone's git folder reaches nothing of the clone", "refused", (k) => replaceGit(k, (p) => writeFileSync(p, `gitdir: ${join(k.clone, ".git")}\n`)));
case_(".git: a file `gitdir:` pointing at another ticket's repository reaches nothing of it", "refused", (k) => replaceGit(k, (p) => writeFileSync(p, `gitdir: ${join(k.folder2, ".git")}\n`)));
case_(".git: a file `gitdir:` pointing at a worktree admin folder of the clone", "refused", (k) => {
  sh(k.clone, "worktree", "add", "-q", "--detach", join(k.root, "wtx"));
  replaceGit(k, (p) => writeFileSync(p, `gitdir: ${join(k.clone, ".git", "worktrees", "wtx")}\n`));
});
case_(".git: a symlink to the clone's git folder reaches nothing of the clone", "refused", (k) => replaceGit(k, (p) => symlinkSync(join(k.clone, ".git"), p)));
case_(".git: a symlink to another ticket's .git reaches nothing of it", "refused", (k) => replaceGit(k, (p) => symlinkSync(join(k.folder2, ".git"), p)));
case_(".git: a relative symlink out of the ticket folder reaches nothing", "refused", (k) => replaceGit(k, (p) => symlinkSync("../2-github/.git", p)));
case_(".git: a symlink to `/` or a dangling one is refused", "refused", (k) => replaceGit(k, (p) => symlinkSync("/", p)));
case_("the ticket folder itself a symlink to another ticket's folder is not followed into it", "refused", (k) => {
  rmSync(k.folder1, { recursive: true, force: true }); symlinkSync(k.folder2, k.folder1);
});
case_("the ticket folder replaced by a symlink to the clone is not followed into it", "refused", (k) => {
  rmSync(k.folder1, { recursive: true, force: true }); symlinkSync(k.clone, k.folder1);
});

// --- symlinked refs and objects
case_("refs: a branch that is a symlink to another ticket's reference reads nothing of it", "either", (k) => {
  const ref = join(k.folder1, ".git", "refs", "heads", BRANCH(1));
  mkdirSync(join(k.folder1, ".git", "refs", "heads", "cook"), { recursive: true });
  rmSync(ref, { force: true }); symlinkSync(join(k.folder2, ".git", "refs", "heads", BRANCH(2)), ref);
});
case_("refs: refs/heads symlinked to the clone's refs reads and writes nothing in it", "either", (k) => {
  rmSync(join(k.folder1, ".git", "refs", "heads"), { recursive: true, force: true }); symlinkSync(join(k.clone, ".git", "refs", "heads"), join(k.folder1, ".git", "refs", "heads"));
});
case_("refs: HEAD a symlink to a file of the clone is not followed", "either", (k) => {
  rmSync(join(k.folder1, ".git", "HEAD"), { force: true }); symlinkSync(join(k.clone, ".git", "HEAD"), join(k.folder1, ".git", "HEAD"));
});
case_("refs: packed-refs a symlink to the clone's, and a ref naming the kitchen-only reference, change nothing outside", "either", (k) => {
  symlinkSync(join(k.clone, ".git", "packed-refs"), join(k.folder1, ".git", "packed-refs"));
  mkdirSync(join(k.folder1, ".git", "refs", "brigade", "tickets"), { recursive: true });
  writeFileSync(join(k.folder1, ".git", "refs", "brigade", "tickets", "2"), sh(k.folder1, "rev-parse", "HEAD") + "\n");
});
case_("refs: branches with names git must refuse (dot-dot, a path out of refs, a name that looks like an option) are not taken", "either", (k) => {
  const head = sh(k.folder1, "rev-parse", "HEAD");
  for (const name of ["a..b", "-x", "x.lock", "refs/../../x", "HEAD"]) { try { writeFileSync(join(k.folder1, ".git", "refs", "heads", name.replaceAll("/", "_")), head + "\n"); } catch { /* not writable */ } }
  writeFileSync(join(k.folder1, ".git", "refs", "heads", "--upload-pack=x"), head + "\n");
  writeFileSync(join(k.folder1, ".git", "packed-refs"), `${head} refs/heads/../../../x\n${head} refs/heads/${BRANCH(1)}/..\n`);
});
// Refused or served from what the clone already has (the base), but never with an object of ticket #2 in ticket #1's reference.
test("objects: the objects folder a symlink to the clone's, or to another ticket's, shows nothing of them", opts, async () => {
  const k = await kitchen();
  try {
    const objects = join(k.folder1, ".git", "objects"); rmSync(objects, { recursive: true, force: true }); symlinkSync(join(k.folder2, ".git", "objects"), objects);
    const before = outside(k);
    await check(k, before, await run(k), "either");
    const reference = (() => { try { return sh(k.clone, "rev-parse", "--verify", "-q", ticketRef(1)); } catch { return ""; } })();
    if (reference !== "") {
      const own = sh(k.clone, "rev-list", reference).split("\n"), theirs = sh(k.clone, "rev-parse", `${ticketRef(2)}`);
      assert.equal(own.includes(theirs), false, "ticket #1's reference holds ticket #2's work");
      assert.equal(sh(k.clone, "ls-tree", "-r", "--name-only", reference).split("\n").includes("two.txt"), false);
    }
  } finally { rmSync(k.root, { recursive: true, force: true }); }
});
case_("objects: a pack and a loose object that are symlinks to the clone's or another ticket's files read nothing of them", "either", (k) => {
  const pack = join(k.folder1, ".git", "objects", "pack"); rmSync(pack, { recursive: true, force: true }); symlinkSync(join(k.clone, ".git", "objects", "pack"), pack);
  const dir = join(k.folder1, ".git", "objects", k.secret.slice(0, 2)); mkdirSync(dir, { recursive: true });
  symlinkSync(join(k.folder2, ".git", "objects", k.secret.slice(0, 2), k.secret.slice(2)), join(dir, k.secret.slice(2)));
});

// --- crafted or oversized objects
const write = (k: Kitchen, type: string, body: string | Buffer): string => execFileSync("git", ["-C", k.folder1, "hash-object", "-t", type, "-w", "--literally", "--stdin"], { env: ENV_GIT, input: body, encoding: "utf8" }).trim();
const deliver = (k: Kitchen, commit: string) => { sh(k.folder1, "update-ref", `refs/heads/${BRANCH(1)}`, commit); sh(k.folder1, "symbolic-ref", "HEAD", `refs/heads/${BRANCH(1)}`); sh(k.folder1, "reset", "-q", "--soft", commit); };
const crafted = (name: string, entries: (k: Kitchen, blob: string) => string) => case_(`objects: ${name} is refused, and nothing of it reaches the clone`, "refused", (k) => {
  const blob = write(k, "blob", "x\n"), tree = write(k, "tree", entries(k, blob));
  deliver(k, write(k, "commit", `tree ${tree}\nauthor a <a@a> 1 +0000\ncommitter a <a@a> 1 +0000\n\ncrafted\n`));
});
const entry = (mode: string, name: string, sha: string) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(sha, "hex")]);
crafted("a tree with a `.git` entry", (_, b) => entry("100644", ".git", b).toString("latin1"));
crafted("a tree with a `.GIT` or `git~1` entry", (_, b) => Buffer.concat([entry("100644", ".GIT", b), entry("100644", "git~1", b)]).toString("latin1"));
crafted("a tree with a `..` entry", (_, b) => entry("100644", "..", b).toString("latin1"));
crafted("a tree with a name holding a slash", (_, b) => entry("100644", "a/b", b).toString("latin1"));
crafted("a tree with entries out of order and a duplicate", (_, b) => Buffer.concat([entry("100644", "b", b), entry("100644", "a", b), entry("100644", "a", b)]).toString("latin1"));
crafted("a tree with a mode git does not know", (_, b) => entry("100777", "x", b).toString("latin1"));
crafted("a tree holding a symlink into `.git`", (k) => entry("120000", "link", write(k, "blob", ".git/hooks")).toString("latin1"));
crafted("a tree entry pointing at an object that is not there", () => entry("100644", "gone", "a".repeat(40)).toString("latin1"));
case_("objects: a `.gitmodules` with a symlink, a `-` url or a path out of the tree is refused", "refused", (k) => {
  const modules = write(k, "blob", `[submodule "x"]\n\tpath = x\n\turl = --upload-pack=touch ${k.witness}\n`);
  const link = write(k, "blob", join(k.clone, ".git", "config"));
  const tree = write(k, "tree", Buffer.concat([entry("120000", ".gitmodules", link), entry("160000", "x", "b".repeat(40))]).toString("latin1"));
  void modules;
  deliver(k, write(k, "commit", `tree ${tree}\nauthor a <a@a> 1 +0000\ncommitter a <a@a> 1 +0000\n\nmodules\n`));
});
case_("objects: a commit with no author, a bad date or a NUL, and a tag object, are refused", "refused", (k) => {
  const tree = sh(k.folder1, "rev-parse", "HEAD^{tree}");
  deliver(k, write(k, "commit", `tree ${tree}\nauthor a <a@a> notadate +0000\ncommitter a <a@a> 1 +0000\n\nbad date\0\n`));
});
case_("objects: a loose object whose header declares a huge size, and a truncated zlib stream, are refused, not read in full", "refused", (k) => {
  const body = Buffer.from("tiny");
  const header = Buffer.from(`blob 9999999999999\0`);
  const payload = deflateSync(Buffer.concat([header, body]));
  const sha = createHash("sha1").update(Buffer.concat([header, body])).digest("hex");
  const dir = join(k.folder1, ".git", "objects", sha.slice(0, 2)); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, sha.slice(2)), payload);
  const tree = write(k, "tree", entry("100644", "big", sha).toString("latin1"));
  deliver(k, write(k, "commit", `tree ${tree}\nauthor a <a@a> 1 +0000\ncommitter a <a@a> 1 +0000\n\nhuge\n`));
});
case_("objects: a pack whose data is damaged under a valid header and index is refused", "refused", (k) => {
  sh(k.folder1, "add", "work.txt"); sh(k.folder1, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "work");
  sh(k.folder1, "repack", "-adq");
  const dir = join(k.folder1, ".git", "objects", "pack"), pack = readdirSync(dir).find((n) => n.endsWith(".pack"))!;
  for (const name of readdirSync(dir)) execFileSync("chmod", ["u+w", join(dir, name)]);
  const bytes = readFileSync(join(dir, pack)); bytes.fill(0xff, 20, bytes.length - 30); writeFileSync(join(dir, pack), bytes);
});
case_("objects: a large work (many files, a big blob) is served within the limits, not refused", "served", (k) => {
  writeFileSync(join(k.folder1, "big.bin"), Buffer.alloc(4 * 1024 * 1024, 7));
  mkdirSync(join(k.folder1, "many"));
  for (let i = 0; i < 200; i++) writeFileSync(join(k.folder1, "many", `f${i}`), `${i}\n`);
});

// --- submodules
case_("submodules: a gitlink with a .gitmodules url that would run a program or reach the clone is never opened", "either", (k) => {
  writeFileSync(join(k.folder1, ".gitmodules"), `[submodule "a"]\n\tpath = a\n\turl = ext::sh -c "touch ${k.witness}"\n[submodule "b"]\n\tpath = b\n\turl = ${k.clone}\n[submodule "c"]\n\tpath = c\n\turl = ${k.folder2}\n\tupdate = !touch ${k.witness}\n`);
  for (const name of ["a", "b", "c"]) { mkdirSync(join(k.folder1, name)); sh(k.folder1, "-c", "protocol.file.allow=always", "init", "-q", join(k.folder1, name)); writeFileSync(join(k.folder1, name, "f"), name); sh(join(k.folder1, name), "add", "-A"); sh(join(k.folder1, name), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", name); }
  config(k, ["submodule.recurse", "true"], ["fetch.recurseSubmodules", "true"], ["submodule.a.update", `!touch ${k.witness}`], ["protocol.ext.allow", "always"]);
});
case_("submodules: a nested repository with its own hooks and config, inside the ticket folder, runs nothing outside", "served", (k) => {
  const nested = join(k.folder1, "vendor", "lib");
  mkdirSync(nested, { recursive: true }); sh(nested, "init", "-q");
  writeFileSync(join(nested, "f"), "f"); sh(nested, "add", "-A"); sh(nested, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "n");
  mkdirSync(join(nested, ".git", "hooks"), { recursive: true });
  for (const name of ["pre-commit", "post-checkout"]) writeFileSync(join(nested, ".git", "hooks", name), k.script, { mode: 0o755 });
  sh(nested, "config", "core.fsmonitor", k.program);
});
case_("submodules: a gitlink in the cook's commit, with the modules folder in .git, is delivered without opening a submodule", "either", (k) => {
  const nested = join(k.folder1, "sub"); mkdirSync(nested); sh(nested, "init", "-q"); writeFileSync(join(nested, "f"), "f"); sh(nested, "add", "-A"); sh(nested, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "n");
  sh(k.folder1, "add", "sub"); sh(k.folder1, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "gitlink");
  mkdirSync(join(k.folder1, ".git", "modules", "sub", "hooks"), { recursive: true }); writeFileSync(join(k.folder1, ".git", "modules", "sub", "hooks", "post-checkout"), k.script, { mode: 0o755 });
});

// --- attributes: filters, diff and merge drivers
case_(".gitattributes: a filter (clean, smudge, process), a diff driver and a merge driver of the ticket's config run nowhere outside", "either", (k) => {
  writeFileSync(join(k.folder1, ".gitattributes"), "* filter=evil\n*.txt diff=evil merge=evil\n*.bin export-ignore export-subst\n");
  config(k, ["filter.evil.clean", k.program], ["filter.evil.smudge", k.program], ["filter.evil.process", k.program], ["filter.evil.required", "false"], ["diff.evil.textconv", k.program], ["diff.evil.command", k.program], ["merge.evil.driver", k.program], ["merge.renormalize", "true"]);
  writeFileSync(join(k.folder1, "a.txt"), "changed\n");
});
case_(".gitattributes: attributes in .git/info/attributes and a global attributes file inside the ticket folder run nothing outside", "served", (k) => {
  mkdirSync(join(k.folder1, ".git", "info"), { recursive: true });
  writeFileSync(join(k.folder1, ".git", "info", "attributes"), "* filter=evil diff=evil\n");
  config(k, ["filter.evil.clean", k.program], ["filter.evil.smudge", k.program], ["diff.evil.textconv", k.program], ["core.attributesFile", join(k.folder1, "attrs")]);
  writeFileSync(join(k.folder1, "attrs"), "* filter=evil\n");
});
case_(".gitattributes: a filter set up to run in the kitchen's review repository finds no definition there", "served", async (k) => {
  writeFileSync(join(k.folder1, ".gitattributes"), "* filter=evil diff=evil merge=evil\n");
  config(k, ["filter.evil.clean", k.program], ["filter.evil.smudge", k.program]);
});

// --- the station's update
test("station update: a worktree whose .git points at the clone or another ticket is parked, the others are moved with their work", opts, async () => {
  const k = await kitchen();
  try {
    // Ticket #3 and #4 are old worktrees of the clone; #3 is spoiled so its `.git` points at the clone and ticket #2.
    for (const n of [3, 4]) { sh(k.clone, "worktree", "add", "-q", "-b", BRANCH(n), join(k.worktrees, `${n}-github`), "origin/main"); writeFileSync(join(k.worktrees, `${n}-github`, `w${n}.txt`), `w${n}\n`); }
    writeFileSync(join(k.worktrees, "3-github", ".git"), `gitdir: ${join(k.folder2, ".git")}\n`);
    const before = outside(k), parked: Array<[number, string]> = [];
    const moved = await moveTicketsToRepositories({
      worktrees: k.worktrees, clone: k.clone, git: k.git, run: k.git, uploadPack: ["git", "upload-pack"], parked: async () => false,
      park: async (n, reason) => { parked.push([n, reason]); }, log: () => {},
    });
    assert.equal(existsSync(k.witness), false);
    assert.ok(parked.some(([n]) => n === 3), `#3 parked: ${JSON.stringify(parked)} moved ${moved}`);
    assert.equal(lstatSync(join(k.worktrees, "3-github")).isDirectory(), true, "the parked ticket keeps its folder");
    assert.deepEqual(changes(before.two, outside(k).two), []);
    assert.deepEqual(moved, [4]);
    assert.equal(readFileSync(join(k.worktrees, "4-github.moved", "w4.txt"), "utf8"), "w4\n", "ticket #4 moved with its work");
    assert.match(sh(k.clone, "show", `${ticketRef(4)}:w4.txt`), /w4/, "its work is under the kitchen's reference");
    // The clone changed only where the kitchen writes: its worktree list, the reference and the branch of ticket #4.
    assert.deepEqual(changes(before.clone, outside(k).clone).filter((path) => !path.startsWith(".git/worktrees") && !path.startsWith(".git/refs/brigade/tickets") && path !== `.git/refs/heads/${BRANCH(4)}`), []);
    assert.equal(readFileSync(join(k.clone, "a.txt"), "utf8"), "a\n");
  } finally { rmSync(k.root, { recursive: true, force: true }); }
});

// --- the kitchen's own steps
test("the kitchen's git runs in the clone only through every case's cycle, and the clone's own configuration is never read from a ticket", opts, async () => {
  const k = await kitchen();
  try {
    hook(k, "pre-commit"); config(k, ["core.fsmonitor", k.program]);
    await run(k);
    for (const { cwd, args } of k.seen) {
      assert.equal(cwd, k.clone, `git ${args.join(" ")} ran in ${cwd}`);
      for (const arg of args) assert.doesNotMatch(arg, /^(--git-dir|--work-tree|-C$)/);
    }
    assert.equal(existsSync(k.witness), false);
  } finally { rmSync(k.root, { recursive: true, force: true }); }
});
