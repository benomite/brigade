// The kitchen's git has a time limit (#5100): a command that never ends is stopped with what it started, the error names
// it, and the station's other projects go on. Before git reads the worktrees' entries, each holds only plain files and
// folders. A command stopped at its limit decides nothing: no try, no park, no work lost. No stop here races a real git
// against a real delay (#5208): the test fires the limit once git has started what never ends, and no other git meets it.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs, { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import { endAgentWorktrees, ownEntry, viewOf } from "../src/bac-a-sable/worktree-view.ts";
import type { Issue } from "../src/kitchen/decide.ts";
import { keptDeliveries } from "../src/kept-deliveries.ts";
import { gitCli, gitLimits, GitTimeout, limitOf, type Git } from "../src/worktree-git.ts";
import { worktreeRepair } from "../src/worktree-repair.ts";
import { ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, fauxGh, jusqua, repertoireTemporaire } from "./outils.ts";

const env = { ...ENV_GIT };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();
const slashes = (path: string) => path.replaceAll("\\", "/");
// Real waits, kept from the timers a test holds.
const realTimer = globalThis.setTimeout;
const pause = (ms: number) => new Promise((resolve) => realTimer(resolve, ms));
const until = async (condition: () => boolean) => { while (!condition()) await pause(10); };
const noPipes = process.platform === "win32" && "skipped on win32: an ordinary account makes no link and no pipe";
const MAIN = join(import.meta.dirname, "../src/kitchen/main.ts");
const ON_SIGNAL = join(import.meta.dirname, "git-limit-on-signal.ts");
// The kitchen's local limit, never reached by a real delay: the fake git that never ends asks the hook to fire it.
const KITCHEN_LIMIT = "61";
// On Linux, a project is served only with a gates file named (#5202): none is open, and no agent leaves.

// A clone of a bare origin, with the worktree of ticket 1.
function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "git-time-limit-")));
  const origin = join(root, "origin.git"), clone = join(root, "clone"), wt = join(root, "wt", "1-github");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "worktree", "add", "-q", "-b", "cook/1-github", wt, "HEAD");
  return { root, origin, clone, wt, entries: join(clone, ".git", "worktrees") };
}

// The limits' timers move only when the test moves them: a real git, quick or slow, is stopped only by the test.
function heldClock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return (ms: number) => t.mock.timers.tick(ms);
}

// A program that writes a line every 50 ms until it is stopped: an editor or an ssh that never ends.
function beating(root: string) {
  const beat = join(root, "beat"), program = join(root, "beating.sh");
  writeFileSync(program, `#!/bin/sh\nwhile :; do echo x >> '${slashes(beat)}'; sleep 0.05; done\n`, { mode: 0o755 });
  const beats = () => (existsSync(beat) ? statSync(beat).size : 0);
  return { program: slashes(program), beats, stillBeating: async () => { const before = beats(); await pause(250); return beats() > before; } };
}

test("two minutes for a command, ten for one that waits on the remote; the environment sets the first (#5100, 1)", () => {
  assert.deepEqual(gitLimits({}), { local: 120_000, network: 600_000 });
  assert.deepEqual(gitLimits({ BRIGADE_GIT_LIMIT_SECONDS: "0.5" }), { local: 500, network: 2500 });
  const limits = { local: 1, network: 5 };
  for (const args of [["fetch", "--quiet", "--prune", "origin"], ["push", "--quiet", "origin", "HEAD:refs/heads/x"], ["ls-remote", "--heads", "origin", "x"], ["pull"], ["clone", "a", "b"]]) assert.equal(limitOf(args, limits), 5, args.join(" "));
  for (const args of [["status", "--porcelain"], ["merge", "--no-edit", "origin/main"], ["--literal-pathspecs", "diff", "x"], ["worktree", "add", "x"], ["show", "origin/main:fetch"]]) assert.equal(limitOf(args, limits), 1, args.join(" "));
});

test("a command that never ends is stopped at its limit with the editor it started, the error names it, and its lock goes: the work is kept (#5100, 1, 3)", async (c) => {
  const t = setup();
  const editor = beating(t.root);
  writeFileSync(join(t.wt, "a.txt"), "work\n");
  sh(t.wt, "add", "a.txt");
  const tick = heldClock(c);
  const git = gitCli({ ...env, GIT_EDITOR: editor.program }, t.clone, { local: 300, network: 1500 });
  const commit = git(t.wt, ["commit", "a.txt"]);
  await Promise.race([until(() => editor.beats() > 0), commit]);
  tick(300);
  await assert.rejects(commit, (error: Error) => error instanceof GitTimeout && /^git commit a\.txt \(in .*1-github\): stopped after 0\.3 s, its time limit$/.test(error.message));
  assert.ok(editor.beats() > 0, "git started the editor");
  assert.equal(await editor.stillBeating(), false, "the editor is stopped with git");
  assert.deepEqual(readdirSync(join(t.entries, "1-github")).filter((name) => name.endsWith(".lock")), []);
  await gitCli(env, t.clone)(t.wt, ["commit", "--quiet", "--no-verify", "-m", "kept"]);
  assert.equal(sh(t.wt, "show", "HEAD:a.txt"), "work");
});

test("a command that waits on the remote runs past the other limit, then is stopped at its own with the ssh it started (#5100, 1)", async (c) => {
  const t = setup();
  const ssh = beating(t.root);
  sh(t.clone, "remote", "set-url", "origin", "ssh://git.example/repo.git");
  const tick = heldClock(c);
  const listing = gitCli({ ...env, GIT_SSH_COMMAND: ssh.program }, t.clone, { local: 100, network: 700 })(t.clone, ["ls-remote", "--heads", "origin"]);
  let ended = false;
  listing.then(() => (ended = true), () => (ended = true));
  await Promise.race([until(() => ssh.beats() > 0), listing]);
  tick(350);
  await pause(100);
  assert.equal(ended, false, "past the local limit, the network command still runs");
  tick(350);
  await assert.rejects(listing, (error: Error) => error instanceof GitTimeout && /^git ls-remote --heads origin \(in .*clone\): stopped after 0\.7 s, its time limit$/.test(error.message));
  assert.equal(await ssh.stillBeating(), false, "ssh is stopped with git");
});

test("before git reads the worktrees' entries, one holding a link or a pipe, or that is a link, is removed without following it (#5100, 2)", { skip: noPipes }, async (c) => {
  const t = setup();
  for (const n of [2, 3, 4]) sh(t.clone, "worktree", "add", "-q", "-b", `cook/${n}-github`, join(t.root, "wt", `${n}-github`), "HEAD");
  const outside = join(t.root, "outside"), folder = join(t.root, "folder");
  writeFileSync(outside, "kept");
  mkdirSync(folder);
  writeFileSync(join(folder, "HEAD"), "kept");
  symlinkSync(outside, join(t.entries, "2-github", "COMMIT_EDITMSG"));
  rmSync(join(t.entries, "3-github", "HEAD"));
  execFileSync("mkfifo", [join(t.entries, "3-github", "HEAD")]);
  rmSync(join(t.entries, "4-github"), { recursive: true });
  symlinkSync(folder, join(t.entries, "4-github"));
  // Plain git would wait on the pipe for ever: the held limit leaves it to the suite's timeout, and stops no git that answers.
  heldClock(c);
  const listed = await gitCli(env, t.clone, { local: 1500, network: 1500 })(t.clone, ["worktree", "list", "--porcelain"]);
  assert.deepEqual(readdirSync(t.entries), ["1-github"]);
  assert.equal(readFileSync(outside, "utf8"), "kept");
  assert.deepEqual(readdirSync(folder), ["HEAD"]);
  assert.match(listed, /1-github\nHEAD /);
  assert.equal(sh(t.wt, "status", "--porcelain"), "");
});

test("a lock another git lets go of, or an entry removed, while the entries are looked at is no link: nothing is removed and git runs (#5100, 2)", async (t) => {
  const s = setup();
  sh(s.clone, "worktree", "add", "-q", "-b", "cook/2-github", join(s.root, "wt", "2-github"), "HEAD");
  writeFileSync(join(s.entries, "1-github", "HEAD.lock"), "");
  // Between the listing and the look: the cook's git lets go of its lock, and `git worktree remove` takes ticket 2's entry.
  const lstat = fs.lstatSync;
  let inside = false;
  const away = (path: string) => { inside = true; try { rmSync(path, { recursive: true, force: true }); } finally { inside = false; } };
  t.mock.method(fs, "lstatSync", (...args: Parameters<typeof lstat>) => {
    const path = String(args[0]);
    if (!inside && basename(path) === "HEAD.lock") away(path);
    const found = lstat(...args);
    if (!inside && path === join(s.entries, "2-github")) away(path);
    return found;
  });
  syncBuiltinESMExports();
  try {
    const git = gitCli(env, s.clone);
    await git(s.clone, ["status", "--porcelain"]);
    writeFileSync(join(s.entries, "1-github", "HEAD.lock"), "");
    assert.equal(await git(s.wt, ["status", "--porcelain"]), "");
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.deepEqual(readdirSync(s.entries), ["1-github"]);
  assert.equal(readFileSync(join(s.entries, "1-github", "HEAD"), "utf8"), "ref: refs/heads/cook/1-github\n");
});

test("the worktree whose entry was removed is repaired as today, and its files are kept (#5100, 2)", { skip: noPipes }, async (c) => {
  const t = setup();
  writeFileSync(join(t.wt, "wip.txt"), "wip");
  execFileSync("mkfifo", [join(t.entries, "1-github", "MERGE_MSG")]);
  heldClock(c);
  const git = gitCli(env, t.clone, { local: 1500, network: 1500 });
  await git(t.clone, ["fetch", "--quiet", "--prune", "origin"]);
  assert.equal(existsSync(join(t.entries, "1-github")), false);
  const repairs = worktreeRepair({ dir: join(t.root, "repairs"), clone: t.clone, git, log: () => {}, act: { labels: async () => {}, comment: async () => {} } as never, deliver: async () => {}, toCook: async () => {} });
  assert.equal(await repairs.ensure(1, t.wt, "cook/1-github", "main"), "ok");
  assert.equal(sh(t.wt, "show", "HEAD:wip.txt"), "wip");
});

test("the agents' view reads only plain files: a `.git` or a `gitdir` that is a link or a pipe names nothing (#5100, 2)", { skip: noPipes }, () => {
  const t = setup();
  const git = join(t.clone, ".git"), dot = join(t.wt, ".git"), copy = join(t.root, "dot-git");
  assert.equal(ownEntry(git, t.wt), "1-github");
  writeFileSync(copy, readFileSync(dot));
  rmSync(dot);
  symlinkSync(copy, dot);
  assert.equal(ownEntry(git, t.wt), null);
  rmSync(dot);
  execFileSync("mkfifo", [dot]);
  assert.equal(ownEntry(git, t.wt), null);
  rmSync(dot);
  writeFileSync(dot, readFileSync(copy));
  const gitdir = join(t.entries, "1-github", "gitdir"), kept = join(t.root, "gitdir");
  writeFileSync(kept, readFileSync(gitdir));
  rmSync(gitdir);
  symlinkSync(kept, gitdir);
  assert.equal(ownEntry(git, t.wt), null);
  // An entry an agent made in its view, whose `gitdir` is a pipe: removed, nothing read.
  const state = join(t.root, "state"), made = join(viewOf(state, t.wt), "worktrees", "made");
  mkdirSync(made, { recursive: true });
  execFileSync("mkfifo", [join(made, "gitdir")]);
  assert.deepEqual(endAgentWorktrees({ state, clone: t.clone, env }, t.wt), []);
  assert.equal(existsSync(made), false);
});

test("a check of a worktree stopped at its limit repairs nothing: the folder stays, nothing is parked (#5100, 3)", async () => {
  const t = setup();
  writeFileSync(join(t.wt, "wip.txt"), "wip");
  const said: string[] = [];
  // Its status is stopped at the limit; every other command answers. The stop is given, not raced against a 1 ms timer that a
  // fast git could beat on a loaded runner (the real stop is proved by the tests around this one).
  const real = gitCli(env, t.clone);
  const git: Git = async (cwd, args, input) => {
    if (args[0] === "status") throw new GitTimeout(`git status (in ${cwd}): stopped after 0.001 s, its time limit`);
    return real(cwd, args, input);
  };
  const repairs = worktreeRepair({ dir: join(t.root, "repairs"), clone: t.clone, git, log: (line) => said.push(line), act: { labels: async (...args: unknown[]) => void said.push(JSON.stringify(args)), comment: async (_n: number, body: string) => void said.push(body) } as never, deliver: async () => void said.push("delivered"), toCook: async () => void said.push("to cook") });
  await assert.rejects(repairs.ensure(1, t.wt, "cook/1-github", "main"), GitTimeout);
  assert.deepEqual(said, []);
  assert.equal(readFileSync(join(t.wt, "wip.txt"), "utf8"), "wip");
  assert.equal(existsSync(`${t.wt}.broken`), false);
  assert.deepEqual(readdirSync(join(t.root, "repairs")), []);
});

test("a push stopped at its limit is no attempt: the delivery is kept, never parked nor sent to a cook (#5100, 3)", async (c) => {
  const t = setup();
  const ssh = beating(t.root);
  sh(t.clone, "remote", "set-url", "origin", "ssh://git.example/repo.git");
  writeFileSync(join(t.wt, "b.txt"), "b\n");
  sh(t.wt, "add", "-A"); sh(t.wt, "commit", "-qm", "b");
  const said: string[] = [];
  // Every command that waits on the remote starts the ssh that never ends: once it beats, the test brings it to its limit.
  const tick = heldClock(c);
  let delivering = true, seen = 0;
  const stopper = (async () => { while (delivering) { if (ssh.beats() > seen) { seen = ssh.beats(); tick(100); } await pause(10); } })();
  const kept = keptDeliveries({ dir: join(t.root, "kept"), clone: t.clone, git: gitCli({ ...env, GIT_SSH_COMMAND: ssh.program }, t.clone, { local: 1500, network: 100 }), mask: (raw) => raw, log: (line) => said.push(line), act: { labels: async (...args: unknown[]) => void said.push(JSON.stringify(args)), comment: async (_n: number, body: string) => void said.push(body) } as never, toCook: async () => void said.push("to cook"), comments: async () => [] });
  const issue = { number: 1, title: "t", labels: ["taken"] } as unknown as Issue;
  for (let i = 0; i < 4; i++) await kept.deliver(issue, t.wt, "main", "Done: a report long enough to be the description of its PR.");
  delivering = false;
  await stopper;
  const left = JSON.parse(readFileSync(join(t.root, "kept", "1.json"), "utf8")) as { attempts: number; parked: boolean; toCook: boolean; head: string; error: string };
  assert.deepEqual({ attempts: left.attempts, parked: left.parked, toCook: left.toCook, head: left.head }, { attempts: 0, parked: false, toCook: false, head: sh(t.wt, "rev-parse", "HEAD") });
  assert.match(left.error, /^git push .*stopped after 0\.1 s, its time limit$/);
  assert.ok(said.every((line) => line.startsWith("#1 not published (attempt 0/3), retried without a cook")), said.join("\n"));
});

test("a project whose git never ends fails its turn at the limit, naming the command, and the station's other project goes on (#5100, 1)", { skip: process.platform === "win32" && "skipped on win32: no pipe in the file system makes git wait for ever, and the kitchen launches no agent there" }, async (t) => {
  const station = realpathSync.native(repertoireTemporaire(t));
  const gh = fauxGh(t);
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "stuck acme/stuck main\nother acme/other main\n");
  for (const name of ["stuck", "other"]) {
    mkdirSync(join(station, name, "depot"), { recursive: true });
    sh(join(station, name, "depot"), "init", "-q");
  }
  // Every git of the stuck project reads its configuration, which includes a pipe no one writes.
  execFileSync("mkfifo", [join(station, "pipe")]);
  appendFileSync(join(station, "stuck", "depot", ".git", "config"), `[include]\n\tpath = ${join(station, "pipe")}\n`);
  // A git of the stuck project has the kitchen stop it at its limit: no real git meets that limit, however slow.
  const bin = join(station, "bin");
  mkdirSync(bin);
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in *'${join(station, "stuck", "depot")}'*) kill -USR2 $PPID;; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const kitchen = spawn(process.execPath, ["--import", ON_SIGNAL, MAIN], { env: { ...env, PATH: `${bin}:${process.env.PATH}`, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_GIT_LIMIT_SECONDS: KITCHEN_LIMIT, BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_GH_BIN: gh.bin }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  // The other project, served after the stuck one in each turn, reaches GitHub (whose fake answers nothing).
  const after = /stuck: turn failed — git config --list -z \(in [^\n]*stuck.depot\): stopped after 61 s, its time limit\n(?:[^\n]*other: [^\n]*\n)*[^\n]*other: turn failed — gh /;
  await jusqua(() => after.test(said));
  assert.ok(gh.appels().length > 0, said);
});

// What the base declares (its risk zones and who merges an epic, its network hosts) read at the limit is no answer: taken for an
// absent file, it would make the release `auto` with no risk zone, and the chef's PRs would merge without the chef.
for (const declared of [".brigade/kitchen.json", ".claude/brigade/reseau"]) {
  test(`a read of the base's ${declared} stopped at its limit fails the turn: risk and release stay, nothing merges (#5100, 3)`, { skip: process.platform === "win32" && "skipped on win32: a shell script cannot stand in for git.exe, and the kitchen launches no agent there" }, async (t) => {
    const station = realpathSync.native(repertoireTemporaire(t));
    const gh = fauxGh(t);
    mkdirSync(join(station, "kitchen"));
    writeFileSync(join(station, "kitchen", "projects"), "chef acme/chef main\n");
    mkdirSync(join(station, "chef", "depot"), { recursive: true });
    sh(join(station, "chef", "depot"), "init", "-q");
    // The base exists and declares nothing, so the one read that stops is the only trouble of the turn.
    mkdirSync(join(station, "chef", "depot", ".brigade"));
    writeFileSync(join(station, "chef", "depot", ".brigade", "kitchen.json"), "{}\n");
    sh(join(station, "chef", "depot"), "add", "-A"); sh(join(station, "chef", "depot"), "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "base");
    sh(join(station, "chef", "depot"), "update-ref", "refs/remotes/origin/main", "HEAD");
    // A git whose `show` (or `ls-tree`) of this file never ends, and has the kitchen stop it at its limit; every other command is
    // the real git's, which no limit meets.
    const bin = join(station, "bin");
    mkdirSync(bin);
    const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
    writeFileSync(join(bin, "git"), `#!/bin/sh\nfor arg; do case "$arg" in *:${declared}|${declared}) kill -USR2 $PPID; exec sleep 1000;; esac; done\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const kitchen = spawn(process.execPath, ["--import", ON_SIGNAL, MAIN], { env: { ...env, PATH: `${bin}:${process.env.PATH}`, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_GIT_LIMIT_SECONDS: KITCHEN_LIMIT, BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_GH_BIN: gh.bin }, stdio: ["ignore", "pipe", "pipe"] });
    t.after(() => void kitchen.kill("SIGKILL"));
    let said = "";
    kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
    kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
    const failed = new RegExp(`chef: turn failed — git (?:show origin/main:|ls-tree origin/main )${declared.replaceAll(".", "\\.")} \\(in [^\\n]*chef.depot\\): stopped after 61 s, its time limit\\n`, "g");
    await jusqua(() => (said.match(failed) ?? []).length >= 2 || gh.appels().length > 0);
    // No turn ran: GitHub was never asked anything, so no PR merged under a release fallen back to `auto`.
    assert.deepEqual(gh.appels(), [], said);
    // Beside the project's lock, read before the turn (#5149): this clone has no origin, so it is unknown.
    assert.doesNotMatch(said, /chef: (?!turn failed — git (?:show|ls-tree)|the lock is unknown: git ls-remote: )/, said);
  });
}
