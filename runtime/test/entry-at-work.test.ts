// A worktree's git entry the kitchen keeps (#5111): a socket, which git's file watcher (`core.fsmonitor`) puts there, is no
// link nor pipe, and git runs beside it. An entry that holds a link or a pipe is still removed as with #5100, even while
// its agent is at work: only that ticket is affected, its worktree is repaired with its files kept, and nothing waits.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { worktreesMounts } from "../src/bac-a-sable/worktree-view.ts";
import { listRuns } from "../src/kitchen/runs.ts";
import { gitCli } from "../src/worktree-git.ts";
import { worktreeRepair } from "../src/worktree-repair.ts";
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

test("an entry with a pipe or a link is still removed while its agent is at work: only that ticket's, its worktree is repaired with its files kept, and the station goes on (#5111, 2)", { skip: process.platform === "win32" && "skipped on win32: no pipe in the file system, and the kitchen launches no agent there" }, async (t) => {
  const station = realpathSync.native(mkdtempSync(join("/tmp", "at-work-")));
  t.after(() => rmSync(station, { recursive: true, force: true }));
  const gh = fauxGh(t);
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "busy acme/busy main\nother acme/other main\n");
  const origin = join(station, "busy", "origin.git"), clone = join(station, "busy", "depot"), entries = join(clone, ".git", "worktrees");
  sh(station, "init", "-q", "--bare", "-b", "main", origin);
  sh(station, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "HEAD:main");
  mkdirSync(join(station, "other", "depot"), { recursive: true });
  sh(join(station, "other", "depot"), "init", "-q");
  const wt = (n: number) => join(station, "busy", ".brigade-worktrees", "busy", `${n}-github`);
  for (const n of [1, 2, 3]) {
    sh(clone, "worktree", "add", "-q", "-b", `cook/${n}-github`, wt(n), "HEAD");
    writeFileSync(join(wt(n), "wip.txt"), `wip ${n}`);
  }
  // Tickets 1 and 2 have a cook at work (its relay is alive): a pipe in the entry of the first, a link in the second's.
  execFileSync("mkfifo", [join(entries, "1-github", "MERGE_MSG")]);
  writeFileSync(join(station, "outside"), "kept");
  symlinkSync(join(station, "outside"), join(entries, "2-github", "COMMIT_EDITMSG"));
  for (const n of [1, 2]) {
    const relay = spawn("sh", ["-c", "sleep 100", `cook-${n}`], { stdio: "ignore" });
    t.after(() => void relay.kill("SIGKILL"));
    const run = join(station, "kitchen", "busy", "runs", `cook-${n}`);
    mkdirSync(run, { recursive: true });
    writeFileSync(join(run, "meta.json"), JSON.stringify({ kind: "cook", issue: n, pr: null, started: Date.now(), worktree: wt(n) }));
    writeFileSync(join(run, "relay.json"), JSON.stringify({ pid: relay.pid, run: `cook-${n}` }));
  }
  const kitchen = spawn(process.execPath, [MAIN], { env: { ...env, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_GIT_LIMIT_SECONDS: "5", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_GH_BIN: gh.bin }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  // Both projects reach GitHub (whose fake answers nothing): no git of theirs waits for the agents.
  await jusqua(() => /busy: turn failed — gh /.test(said) && /other: turn failed — gh /.test(said));
  kitchen.kill("SIGKILL");
  assert.deepEqual(readdirSync(entries), ["3-github"], said);
  assert.doesNotMatch(said, /stopped after|link or a pipe/);
  assert.deepEqual(listRuns(join(station, "kitchen", "busy", "runs")).running.map((run) => run.name).sort(), ["cook-1", "cook-2"], "the cooks are still at work");
  assert.equal(readFileSync(join(station, "outside"), "utf8"), "kept");
  for (const n of [1, 2, 3]) assert.equal(readFileSync(join(wt(n), "wip.txt"), "utf8"), `wip ${n}`);
  assert.equal(sh(wt(3), "status", "--porcelain"), "?? wip.txt");
  // Their worktrees are repaired as with #5100, their files kept.
  const git = gitCli(env, clone, { local: 1500, network: 1500 });
  const repairs = worktreeRepair({ dir: join(station, "repairs"), clone, git, log: () => {}, act: { labels: async () => {}, comment: async () => {} } as never, deliver: async () => {}, toCook: async () => {} });
  for (const n of [1, 2]) {
    assert.equal(await repairs.ensure(n, wt(n), `cook/${n}-github`, "main"), "ok");
    assert.equal(sh(wt(n), "show", "HEAD:wip.txt"), `wip ${n}`);
  }
});
