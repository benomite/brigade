// Moving tickets in progress from worktrees to ticket repositories (#5221).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { moveTicketsToRepositories } from "../src/repositories/ticket-move.ts";
import { ticketRef } from "../src/repositories/ticket-fetch.ts";
import { createTicketRepo } from "../src/repositories/ticket-repo.ts";
import { gitCli } from "../src/shared/worktree-git.ts";
import { ENV_GIT } from "./outils.ts";
import { plainSandbox } from "./support/plain-kitchen.ts";
import { ticketSandbox } from "../src/launch/ticket-sandbox.ts";

const env = { ...ENV_GIT };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ticket-move-")));
  const clone = join(root, "clone"), worktrees = join(root, "wt");
  sh(root, "init", "-q", "-b", "main", clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init");
  mkdirSync(worktrees);
  const git = gitCli(env, clone);
  const parks: { ticket: number; reason: string }[] = [];
  const parkedTickets = new Set<number>();
  const logs: string[] = [];
  const step = () => moveTicketsToRepositories({
    worktrees, clone, git, sandbox: plainSandbox, log: (line) => logs.push(line),
    parked: async (ticket) => parkedTickets.has(ticket),
    park: async (ticket, reason) => { parks.push({ ticket, reason }); parkedTickets.add(ticket); },
  });
  return { root, clone, worktrees, git, parks, logs, step };
}

test("an old worktree with commits and uncommitted changes ends as a ticket repository whose branch holds both", async () => {
  const t = setup();
  const wt = join(t.worktrees, "7-github");
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/7-github", wt);
  writeFileSync(join(wt, "b.txt"), "committed\n");
  sh(wt, "add", "-A"); sh(wt, "commit", "-qm", "work");
  writeFileSync(join(wt, "c.txt"), "left\n");
  writeFileSync(join(wt, "a.txt"), "changed\n");

  assert.deepEqual(await t.step(), [7], t.logs.join("\n"));
  assert.deepEqual(t.parks, []);
  assert.equal(existsSync(wt), false);
  assert.equal(sh(t.clone, "worktree", "list", "--porcelain").includes("7-github"), false);
  assert.ok(existsSync(join(t.worktrees, "7-github.moved", "c.txt")));

  // The next prepare makes the ticket repository from the fetched commit.
  const commit = sh(t.clone, "rev-parse", ticketRef(7));
  const repo = join(t.worktrees, "7-github");
  mkdirSync(repo);
  const plain = async (cwd: string, args: string[]) => sh(cwd, ...args);
  await createTicketRepo(plain, plain, t.clone, repo, "cook/7-github", commit);
  assert.ok(lstatSync(join(repo, ".git")).isDirectory());
  assert.equal(sh(repo, "branch", "--show-current"), "cook/7-github");
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "committed\n");
  assert.equal(readFileSync(join(repo, "c.txt"), "utf8"), "left\n");
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "changed\n");
});

test("an old worktree git cannot read parks its ticket with the reason and keeps the folder", async () => {
  const t = setup();
  const wt = join(t.worktrees, "8-github");
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/8-github", wt);
  rmSync(join(wt, ".git")); // git hides `.git` on Windows, where a hidden file is not opened for writing
  writeFileSync(join(wt, ".git"), "gitdir: /nowhere/at/all\n");
  writeFileSync(join(wt, "keep.txt"), "mine\n");

  assert.deepEqual(await t.step(), []);
  assert.equal(t.parks.length, 1);
  assert.equal(t.parks[0]!.ticket, 8);
  assert.match(t.parks[0]!.reason, /could not move/);
  assert.equal(readFileSync(join(wt, "keep.txt"), "utf8"), "mine\n");
  assert.ok(lstatSync(join(wt, ".git")).isFile());
  assert.throws(() => sh(t.clone, "rev-parse", "--verify", ticketRef(8)));
});

test("running the step twice changes nothing the second time", async () => {
  const t = setup();
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/7-github", join(t.worktrees, "7-github"));
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/8-github", join(t.worktrees, "8-github"));
  rmSync(join(t.worktrees, "8-github", ".git"));
  writeFileSync(join(t.worktrees, "8-github", ".git"), "gitdir: /nowhere/at/all\n");
  await t.step();
  const state = () => [sh(t.clone, "for-each-ref"), sh(t.clone, "worktree", "list"), execFileSync("ls", ["-A", t.worktrees], { encoding: "utf8" })].join("\n");
  const before = state(), parks = t.parks.length, logs = t.logs.length;
  assert.deepEqual(await t.step(), []);
  assert.equal(state(), before);
  assert.equal(t.parks.length, parks);
  assert.equal(t.logs.length, logs);
});

test("kitchen-only worktrees are untouched", async () => {
  const t = setup();
  const epic = join(t.worktrees, "epic-5213");
  sh(t.clone, "worktree", "add", "-q", "-b", "epic/5213", epic);
  writeFileSync(join(epic, "dirty.txt"), "x\n");
  const before = sh(t.clone, "worktree", "list");
  assert.deepEqual(await t.step(), []);
  assert.equal(sh(t.clone, "worktree", "list"), before);
  assert.ok(lstatSync(join(epic, ".git")).isFile());
  assert.equal(sh(epic, "status", "--porcelain"), "?? dirty.txt");
  assert.deepEqual(t.parks, []);
});

test("a plain file named <n>-github in the worktrees folder is skipped, and the next ticket is still moved", async () => {
  const t = setup();
  writeFileSync(join(t.worktrees, "1-github"), "not a folder\n");
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/2", join(t.worktrees, "2-github"));
  assert.deepEqual(await t.step(), [2]);
  assert.deepEqual(t.parks, []);
  assert.ok(existsSync(join(t.worktrees, "1-github")));
});

// A sandbox that writes down where each step ran, over the plain git.
function spied(t: ReturnType<typeof setup>) {
  const steps: { how: string; cwd: string; args: string[] }[] = [], packs: string[] = [];
  const kitchen = async (cwd: string, args: string[]) => { steps.push({ how: "kitchen", cwd, args }); return sh(cwd, ...args); };
  const sandboxed = (how: string) => async (cwd: string, args: string[]) => { steps.push({ how, cwd, args }); return sh(cwd, ...args); };
  const sandbox = { write: sandboxed("write"), read: sandboxed("read"), uploadPack: (folder: string) => { packs.push(folder); return ["git", "upload-pack"]; } };
  const step = () => moveTicketsToRepositories({ worktrees: t.worktrees, clone: t.clone, git: kitchen, sandbox, log: () => {}, parked: async () => false, park: async (ticket, reason) => { t.parks.push({ ticket, reason }); } });
  return { steps, packs, step };
}

test("the kitchen's own git never runs in an old worktree: every step there goes through the sandbox", async () => {
  const t = setup();
  const wt = join(t.worktrees, "7-github");
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/7-github", wt);
  writeFileSync(join(wt, "left.txt"), "left\n");
  const s = spied(t);
  assert.deepEqual(await s.step(), [7]);
  assert.ok(s.steps.some((one) => one.how === "write" && one.cwd === wt && one.args.includes("commit")));
  for (const one of s.steps.filter((step) => step.how === "kitchen")) assert.equal(one.cwd, t.clone, `git ${one.args.join(" ")} ran in ${one.cwd}`);
  assert.deepEqual(s.packs, [wt]);
  assert.equal(sh(t.clone, "show", `${ticketRef(7)}:left.txt`), "left");
});

test("a worktree whose .git points outside its own place is parked with its folder kept, and no git ran in it", async () => {
  const t = setup();
  const other = join(t.worktrees, "2-github");
  sh(t.root, "init", "-q", "-b", "main", other);
  for (const [n, target] of [[3, join(other, ".git")], [4, t.clone], [5, join(t.clone, ".git")]] as const) {
    const wt = join(t.worktrees, `${n}-github`);
    mkdirSync(wt);
    writeFileSync(join(wt, ".git"), `gitdir: ${target}\n`);
    writeFileSync(join(wt, "keep.txt"), "mine\n");
  }
  const s = spied(t);
  assert.deepEqual(await s.step(), []);
  assert.deepEqual(t.parks.map((park) => park.ticket), [3, 4, 5]);
  assert.deepEqual(s.steps.filter((one) => one.cwd !== t.clone), []);
  assert.deepEqual(s.packs, []);
  for (const n of [3, 4, 5]) {
    assert.equal(readFileSync(join(t.worktrees, `${n}-github`, "keep.txt"), "utf8"), "mine\n");
    assert.ok(lstatSync(join(t.worktrees, `${n}-github`, ".git")).isFile());
  }
});

test("a move that fails after the folder was made a repository gives its .git file back", async () => {
  const t = setup();
  const wt = join(t.worktrees, "6-github");
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/6-github", wt);
  const before = readFileSync(join(wt, ".git"), "utf8");
  const failing = { write: async () => { throw new Error("sandbox refused"); }, read: async () => "", uploadPack: () => ["git", "upload-pack"] };
  const moved = await moveTicketsToRepositories({ worktrees: t.worktrees, clone: t.clone, git: t.git, sandbox: failing, log: () => {}, parked: async () => false, park: async (ticket, reason) => { t.parks.push({ ticket, reason }); } });
  assert.deepEqual(moved, []);
  assert.equal(readFileSync(join(wt, ".git"), "utf8"), before);
  assert.equal(t.parks.length, 1);
});

test("on macOS the sandbox's upload-pack for an old worktree is Seatbelt's, never bwrap", { skip: process.platform === "win32" && "the fake Seatbelt is /usr/bin/true, which Windows does not have" }, () => {
  const t = setup();
  const wt = join(t.worktrees, "7-github");
  sh(t.clone, "worktree", "add", "-q", "-b", "cook/7-github", wt);
  const pack = ticketSandbox(t.clone, { PATH: "/usr/bin:/bin" }, "darwin", "/usr/bin/true").uploadPack(wt);
  assert.equal(pack[0], "/usr/bin/true");
  assert.ok(!pack.some((word) => word.includes("bwrap")));
  assert.deepEqual(pack.slice(-2), ["git", "upload-pack"]);
});

test("a project whose worktrees folder does not exist yet is served: the step ends true and nothing throws (#5302)", async () => {
  const t = setup();
  rmSync(t.worktrees, { recursive: true });
  const { moveAtStart } = await import("../src/repositories/ticket-move.ts");
  const done = await moveAtStart({ worktrees: t.worktrees, clone: t.clone, git: t.git, sandbox: plainSandbox, log: (line) => t.logs.push(line), busy: [] }, [], { labels: async () => {}, comment: async () => {} }, (text) => text);
  assert.equal(done, true);
  assert.deepEqual(t.logs, []);
});
