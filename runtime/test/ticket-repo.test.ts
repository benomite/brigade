import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bringInTarget, commitLeftovers, createTicketRepo, headAndAhead, resetTo } from "../src/ticket-repo.ts";
import type { Git } from "../src/worktree-git.ts";

const plain: Git = async (cwd, args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", cwd, ...args], { encoding: "utf8" }).trim();

// A runner that knows who commits.
const runner: Git = (cwd, args) => plain(cwd, ["-c", "user.name=t", "-c", "user.email=t@t", ...args]);

function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ticket-repo-")));
  const clone = join(root, "clone");
  mkdirSync(clone);
  sh(clone, "init", "-q", "-b", "main");
  writeFileSync(join(clone, "a.txt"), "one\n");
  sh(clone, "add", "-A");
  sh(clone, "commit", "-q", "-m", "first");
  sh(clone, "gc", "-q");
  const first = sh(clone, "rev-parse", "HEAD");
  writeFileSync(join(clone, "a.txt"), "two\n");
  sh(clone, "commit", "-qam", "second");
  const second = sh(clone, "rev-parse", "HEAD");
  const calls: string[] = [];
  const kitchen: Git = (cwd, args, input) => (calls.push(cwd), plain(cwd, args));
  const folder = join(root, "wt", "7-github");
  mkdirSync(folder, { recursive: true });
  return { root, clone, first, second, calls, kitchen, folder };
}

test("a new ticket repository has the branch at the commit and borrows the clone's objects", async () => {
  const s = setup();
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "cook/7-github", s.first, { branch: "main", commit: s.first });
  assert.equal(sh(s.folder, "rev-parse", "HEAD"), s.first);
  assert.equal(sh(s.folder, "branch", "--show-current"), "cook/7-github");
  assert.equal(readFileSync(join(s.folder, "a.txt"), "utf8"), "one\n");
  const alternates = readFileSync(join(s.folder, ".git", "objects", "info", "alternates"), "utf8").trim();
  assert.equal(alternates, join(s.clone, ".git", "objects"));
  assert.deepEqual(readdirSync(join(s.folder, ".git", "objects", "pack")), []);
  assert.equal(repo.folder, s.folder);
});

test("only the creation runs the kitchen's git, and never with a ticket folder as its cwd", async () => {
  const s = setup();
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "b", s.first, { branch: "main", commit: s.second });
  const after = s.calls.length;
  await bringInTarget(repo, "main");
  await commitLeftovers(repo, 7, () => {});
  await resetTo(repo, s.first);
  await headAndAhead(repo, "main");
  assert.equal(s.calls.length, after);
  assert.deepEqual([...new Set(s.calls)], [s.clone]);
});

test("bringing in the target merges it, and leaves a conflict to the cook", async () => {
  const s = setup();
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "b", s.first, { branch: "main", commit: s.second });
  assert.equal(await bringInTarget(repo, "main"), true);
  assert.equal(sh(s.folder, "rev-parse", "HEAD"), s.second);
  await resetTo(repo, s.first);
  writeFileSync(join(s.folder, "a.txt"), "mine\n");
  sh(s.folder, "commit", "-qam", "mine");
  assert.equal(await bringInTarget(repo, "main"), false);
  assert.ok(existsSync(join(s.folder, ".git", "MERGE_HEAD")));
  assert.match(readFileSync(join(s.folder, "a.txt"), "utf8"), /<<<<<<</);
});

test("leftovers are committed with the delivery's message, or nothing is", async () => {
  const s = setup();
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "b", s.first, { branch: "main", commit: s.first });
  assert.equal(await commitLeftovers(repo, 7, () => {}), "nothing");
  writeFileSync(join(s.folder, "new.txt"), "x\n");
  assert.equal(await commitLeftovers(repo, 7, () => {}), "committed");
  assert.equal(sh(s.folder, "log", "-1", "--format=%s"), "#7 — work left uncommitted by the cook");
  assert.deepEqual(await headAndAhead(repo, "main"), { head: sh(s.folder, "rev-parse", "HEAD"), ahead: 1 });
});

test("work that cannot be committed stays staged and is logged", async () => {
  const s = setup();
  const failing: Git = (cwd, args) => (args[0] === "commit" ? Promise.reject(new Error("git commit: refused")) : runner(cwd, args));
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "b", s.first, { branch: "main", commit: s.first });
  writeFileSync(join(s.folder, "new.txt"), "x\n");
  const lines: string[] = [];
  assert.equal(await commitLeftovers({ ...repo, run: failing }, 7, (l) => lines.push(l)), "staged");
  assert.match(lines[0]!, /#7 the work its cook left was not committed — git commit: refused/);
});

test("a lock left by the cook's killed git commit does not stop the kitchen from committing its work, on a branch that already has a commit", async () => {
  const s = setup();
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "b", s.first, { branch: "main", commit: s.first });
  writeFileSync(join(s.folder, "one.txt"), "1\n");
  sh(s.folder, "add", "-A");
  sh(s.folder, "commit", "-qm", "delivery");
  writeFileSync(join(s.folder, "fix.txt"), "fix\n");
  writeFileSync(join(s.folder, ".git", "index.lock"), "");
  assert.equal(await commitLeftovers(repo, 7, () => {}), "committed");
  assert.equal(sh(s.folder, "show", "--name-only", "--format=", "HEAD"), "fix.txt");
  assert.equal((await headAndAhead(repo, "main")).ahead, 2);
});

test("reset puts the folder back at a commit", async () => {
  const s = setup();
  const repo = await createTicketRepo(s.kitchen, runner, s.clone, s.folder, "b", s.second, { branch: "main", commit: s.first });
  writeFileSync(join(s.folder, "a.txt"), "dirty\n");
  await resetTo(repo, s.first);
  assert.equal(sh(s.folder, "rev-parse", "HEAD"), s.first);
  assert.equal(readFileSync(join(s.folder, "a.txt"), "utf8"), "one\n");
  assert.equal((await headAndAhead(repo, "main")).ahead, 0);
});
