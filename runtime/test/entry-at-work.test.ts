// A worktree's git entry the kitchen keeps (#5111): a socket, which git's file watcher (`core.fsmonitor`) puts there, is no
// link nor pipe, and git runs beside it. An entry that holds a link or a pipe is never removed while an agent is at work in
// its worktree: the kitchen's git waits for the agent to end, without hanging, and the station's other projects go on.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { worktreesAtWork } from "../src/kitchen/runs.ts";
import { worktreesMounts } from "../src/bac-a-sable/worktree-view.ts";
import { gitCli, GitDeferred, timedOut } from "../src/worktree-git.ts";
import { ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, fauxGh, jusqua, repertoireTemporaire } from "./outils.ts";

const env = { ...ENV_GIT };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();
const noPipes = process.platform === "win32" && "skipped on win32: an ordinary account makes no link, no pipe and no socket in the file system";
const MAIN = join(import.meta.dirname, "../src/kitchen/main.ts");

// A clone of a bare origin, with the worktrees of the tickets given. Under /tmp: a socket's path has at most 104 bytes.
function setup(...tickets: number[]) {
  const root = realpathSync.native(mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "at-work-")));
  const origin = join(root, "origin.git"), clone = join(root, "clone");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "HEAD:main");
  const wt = (n: number) => join(root, "wt", `${n}-github`);
  for (const n of tickets) sh(clone, "worktree", "add", "-q", "-b", `cook/${n}-github`, wt(n), "HEAD");
  return { root, clone, wt, entries: join(clone, ".git", "worktrees") };
}

// The socket git's file watcher listens on, in the worktree's entry.
async function watcherSocket(entry: string): Promise<{ path: string; server: Server }> {
  const path = join(entry, "fsmonitor--daemon.ipc"), server = createServer();
  await new Promise<void>((done) => server.listen(path, done));
  return { path, server };
}

test("an entry that holds git's file watcher socket is kept, and git runs in its worktree and in the clone; a pipe or a link is still removed (#5111, 1)", { skip: noPipes }, async (t) => {
  const s = setup(1, 2, 3);
  const socket = await watcherSocket(join(s.entries, "1-github"));
  t.after(() => socket.server.close());
  rmSync(join(s.entries, "2-github", "HEAD"));
  execFileSync("mkfifo", [join(s.entries, "2-github", "HEAD")]);
  writeFileSync(join(s.root, "outside"), "kept");
  symlinkSync(join(s.root, "outside"), join(s.entries, "3-github", "COMMIT_EDITMSG"));
  const git = gitCli(env, s.clone, { local: 1500, network: 1500 });
  assert.match(await git(s.clone, ["worktree", "list", "--porcelain"]), /1-github\nHEAD /);
  assert.deepEqual(readdirSync(s.entries), ["1-github"]);
  assert.ok(lstatSync(socket.path).isSocket());
  assert.equal(readFileSync(join(s.root, "outside"), "utf8"), "kept");
  writeFileSync(join(s.wt(1), "b.txt"), "b\n");
  await git(s.wt(1), ["add", "-A"]);
  await git(s.wt(1), ["commit", "--quiet", "--no-verify", "-m", "b"]);
  assert.equal(await git(s.wt(1), ["status", "--porcelain"]), "");
  assert.equal(sh(s.wt(1), "show", "HEAD:b.txt"), "b");
  assert.ok(lstatSync(socket.path).isSocket());
  // The other agents see that entry, read-only: their git keeps what it staged (#5104).
  const view = join(s.root, "view");
  mkdirSync(view);
  assert.ok(worktreesMounts(join(s.clone, ".git"), view, s.wt(9), "--bind").includes(join(s.entries, "1-github")));
});

test("an entry with a pipe or a link is kept while an agent is at work in its worktree: git waits for it without hanging, then removes it (#5111, 2)", { skip: noPipes }, async () => {
  const s = setup(1, 2, 3, 4);
  // A pipe in HEAD, which every reader of the worktrees opens; a link; a pipe in an entry the agent renamed and whose
  // worktree's `.git` it made a link: its `gitdir` still names it.
  rmSync(join(s.entries, "1-github", "HEAD"));
  execFileSync("mkfifo", [join(s.entries, "1-github", "HEAD")]);
  writeFileSync(join(s.root, "outside"), "kept");
  symlinkSync(join(s.root, "outside"), join(s.entries, "2-github", "COMMIT_EDITMSG"));
  renameSync(join(s.entries, "3-github"), join(s.entries, "renamed"));
  writeFileSync(join(s.root, "dot-git"), `gitdir: ${join(s.entries, "renamed")}\n`);
  rmSync(join(s.wt(3), ".git"));
  symlinkSync(join(s.root, "dot-git"), join(s.wt(3), ".git"));
  execFileSync("mkfifo", [join(s.entries, "renamed", "MERGE_MSG")]);
  let atWork = [s.wt(1), s.wt(2), s.wt(3)];
  const git = gitCli(env, s.clone, { local: 1500, network: 1500 }, () => atWork);
  for (const [cwd, args] of [[s.clone, ["worktree", "list", "--porcelain"]], [s.clone, ["fetch", "--quiet", "origin"]], [s.wt(4), ["status", "--porcelain"]]] as const) {
    const started = Date.now();
    await assert.rejects(git(cwd, [...args]), (error: Error) => error instanceof GitDeferred && timedOut(error) && /: the entry 1-github, 2-github, renamed holds a link or a pipe while its agent is at work: git runs once it has ended$/.test(error.message));
    assert.ok(Date.now() - started < 1000, "git did not wait on the pipe");
  }
  assert.deepEqual(readdirSync(s.entries).sort(), ["1-github", "2-github", "4-github", "renamed"]);
  assert.ok(lstatSync(join(s.entries, "1-github", "HEAD")).isFIFO());
  assert.ok(lstatSync(join(s.entries, "2-github", "COMMIT_EDITMSG")).isSymbolicLink());
  // The agents of tickets 2 and 3 ended: their entries go, and git still waits for the one at work.
  atWork = [s.wt(1)];
  await assert.rejects(git(s.clone, ["worktree", "list"]), /: the entry 1-github holds a link or a pipe while its agent is at work/);
  assert.deepEqual(readdirSync(s.entries).sort(), ["1-github", "4-github"]);
  atWork = [];
  assert.match(await git(s.clone, ["worktree", "list", "--porcelain"]), /4-github\nHEAD /);
  assert.deepEqual(readdirSync(s.entries), ["4-github"]);
  assert.equal(readFileSync(join(s.root, "outside"), "utf8"), "kept");
});

test("the worktrees at work are those of the runs whose relay is alive and that have not ended (#5111, 2)", { skip: process.platform === "win32" && "skipped on win32: a run's relay is found through the process list of a POSIX system" }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "runs-"));
  const relay = spawn("sh", ["-c", "sleep 100", "cook-1"], { stdio: "ignore" });
  t.after(() => void relay.kill("SIGKILL"));
  const run = (name: string, worktree: string | null, alive: boolean, ended: boolean) => {
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, "meta.json"), JSON.stringify({ kind: "cook", issue: 1, pr: null, started: 0, worktree }));
    writeFileSync(join(root, name, "relay.json"), JSON.stringify({ pid: alive ? relay.pid : 2 ** 22 + 1, run: name }));
    if (ended) writeFileSync(join(root, name, "end.json"), JSON.stringify({ code: 0, signal: null, masques: 0 }));
  };
  run("cook-1", "/w/1-github", true, false);
  run("supervisor", null, true, false);
  run("pass-2", "/w/2-github", false, false);
  run("cook-3", "/w/3-github", true, true);
  assert.deepEqual(worktreesAtWork(root), ["/w/1-github"]);
  assert.deepEqual(worktreesAtWork(join(root, "none")), []);
});

test("the kitchen keeps the entry of a cook at work and the station's other project goes on; once the cook has ended, the entry goes (#5111, 2)", { skip: process.platform === "win32" && "skipped on win32: no pipe in the file system, and the kitchen launches no agent there" }, async (t) => {
  const station = realpathSync.native(repertoireTemporaire(t));
  const gh = fauxGh(t);
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "busy acme/busy main\nother acme/other main\n");
  for (const name of ["busy", "other"]) {
    mkdirSync(join(station, name, "depot"), { recursive: true });
    sh(join(station, name, "depot"), "init", "-q");
    sh(join(station, name, "depot"), "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
  }
  const wt = join(station, "busy", ".brigade-worktrees", "busy", "1-github"), entry = join(station, "busy", "depot", ".git", "worktrees", "1-github");
  sh(join(station, "busy", "depot"), "worktree", "add", "-q", "-b", "cook/1-github", wt);
  execFileSync("mkfifo", [join(entry, "MERGE_MSG")]);
  // The cook of ticket 1, at work: its relay is alive.
  const relay = spawn("sh", ["-c", "sleep 100", "cook-1"], { stdio: "ignore" });
  t.after(() => void relay.kill("SIGKILL"));
  const run = join(station, "kitchen", "busy", "runs", "cook-1");
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, "meta.json"), JSON.stringify({ kind: "cook", issue: 1, pr: null, started: Date.now(), worktree: wt }));
  writeFileSync(join(run, "relay.json"), JSON.stringify({ pid: relay.pid, run: "cook-1" }));
  const kitchen = spawn(process.execPath, [MAIN], { env: { ...env, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_GIT_LIMIT_SECONDS: "5", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_GH_BIN: gh.bin }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  const waits = /busy: turn failed — git [^\n]*: the entry 1-github holds a link or a pipe while its agent is at work: git runs once it has ended\n(?:[^\n]*\n)*?[^\n]*other: /;
  await jusqua(() => (said.match(new RegExp(waits.source, "g")) ?? []).length >= 2);
  assert.ok(lstatSync(join(entry, "MERGE_MSG")).isFIFO(), said);
  relay.kill("SIGKILL");
  await jusqua(() => !existsSync(entry));
});
