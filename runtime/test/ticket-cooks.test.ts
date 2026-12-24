// A cook in its ticket repository (#5218): what its enclosure lets it write on Linux and on macOS, and the steps from its take to
// the fetch of its work, with the sandbox of the station (bwrap, Linux only) where the test needs it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { test } from "node:test";
import type { Sondes } from "../src/bac-a-sable/detection.ts";
import { launcherOf } from "../src/bac-a-sable/kitchen-launch.ts";
import { ticketSandbox } from "../src/bac-a-sable/ticket-sandbox.ts";
import { configCloison, envelopper, sous } from "../src/cloison.ts";
import { prompts } from "../src/kitchen/agents.ts";
import { ticketCooks } from "../src/ticket-cook.ts";
import { ListingFailed } from "../src/ticket-quiet.ts";
import { ticketRef } from "../src/ticket-fetch.ts";
import { gitCli } from "../src/worktree-git.ts";
import { plainSandbox } from "./support/plain-kitchen.ts";
import { ENV_GIT } from "./outils.ts";

const usable = process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })();
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", stdio: "pipe" }).trim();

// A project: its clone with `origin`, and where the tickets' folders go. `hidden`: the station's state, which the enclosure hides.
function station() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ticket-cooks-")));
  const origin = join(root, "origin.git"), clone = join(root, "hidden", "depot"), worktrees = join(root, "wt");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  mkdirSync(join(root, "hidden"));
  sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "HEAD:main");
  mkdirSync(worktrees);
  const git = gitCli(ENV_GIT, clone);
  const lines: string[] = [];
  const cooks = (sandbox = plainSandbox) => ticketCooks({ clone, worktrees, git, sandbox, log: (line) => lines.push(line) });
  return { root, clone, worktrees, state: join(root, "hidden", "state"), git, cooks, lines };
}

test("a cook's enclosure on Linux gives it its own ticket folder to write and the clone's objects to read, and nothing else (#5218)", { skip: !usable }, async () => {
  const s = station();
  const tickets = s.cooks();
  {
    const [one, two] = [await tickets.prepare(1, "cook/1-github", "main"), await tickets.prepare(2, "cook/2-github", "main")];
    const home = join(s.root, "home");
    mkdirSync(home);
    const cloison = configCloison({ BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap", BRIGADE_SANDBOX_HIDDEN: join(s.root, "hidden"), HOME: home, PATH: process.env.PATH }, { repertoireEtat: s.state, clone: s.clone });
    const inside = (script: string) => {
      const { commande, args } = envelopper(cloison, { commande: "sh", args: ["-c", script] }, { cwd: one, depot: "ecriture" });
      return execFileSync(commande, args, { env: { PATH: process.env.PATH }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    };
    // Its own folder is its to write, and git there reads the clone's objects.
    assert.equal(inside(`echo mine > own.txt && git log --format=%s -1 && cat a.txt`).trim(), "init\na");
    for (const path of [join(s.clone, "x"), join(s.clone, ".git", "config"), join(s.clone, ".git", "hooks", "x"), join(s.clone, ".git", "objects", "x"), join(two, "x"), join(s.worktrees, "x")]) {
      assert.throws(() => inside(`echo hacked > '${path}'`), `wrote ${path}`);
      assert.equal(existsSync(path) && readFileSync(path, "utf8").includes("hacked"), false, path);
    }
    // Another ticket's files are not even there to read; the clone shows its objects alone.
    writeFileSync(join(two, "secret"), "s");
    assert.throws(() => inside(`cat '${join(two, "secret")}'`));
    assert.equal(inside(`ls -A '${s.clone}/.git'`).trim(), "objects");
    assert.equal(readFileSync(join(one, "own.txt"), "utf8"), "mine\n");
  }
});

// A Mac: Claude Code's sandbox, where a cook writes only where its launch lists.
const mac: Sondes = { plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300 (Claude Code)", temporaire: () => "/private/var/folders/xy/T" };

test("a cook's sandbox on macOS lets it write only in its own ticket folder: not in the clone, nor in another ticket's folder (#5218)", () => {
  const [root, home] = ["/Users/chef/Library/Application Support/brigade", "/Users/chef"];
  const [clone, worktrees] = [posix.join(root, "depot"), posix.join(root, "state", "worktrees")];
  const launcher = launcherOf({ project: "demo", env: { HOME: home, PATH: process.env.PATH }, binary: "claude", state: posix.join(root, "state"), clone, worktrees, hosts: () => [], probes: mac, portOf: () => null });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  const [own, other] = [posix.join(worktrees, "7-github"), posix.join(worktrees, "8-github")];
  const { sandbox } = JSON.parse((args => args[args.indexOf("--settings") + 1] as string)(launcher.launch("cook", own, true, { model: "sonnet", effort: "low" }, "ticket").args)) as { sandbox: { filesystem: { allowWrite: string[] } } };
  const written = sandbox.filesystem.allowWrite;
  assert.ok(written.includes(own));
  // Nothing written is the clone or another ticket's folder, nor a folder over them.
  for (const place of written) for (const guarded of [clone, other, worktrees]) assert.equal(sous(place, guarded) && place !== own, false, `${place} would cover ${guarded}`);
  for (const place of written) assert.equal(sous(clone, place) || sous(other, place), false, `${place} lies in the clone or another ticket's folder`);
  // Its read-only launches (the pass, the manager) write nowhere.
  const read = JSON.parse((args => args[args.indexOf("--settings") + 1] as string)(launcher.launch("pass", own, false, { model: "opus", effort: "low" }, "input").args)) as { sandbox: { filesystem: { allowWrite: string[] } } };
  assert.deepEqual(read.sandbox.filesystem.allowWrite, []);
});

test("a ticket repository is made once and reused: a new take takes the target in again, and what the cook left is kept (#5218)", async () => {
  const s = station(), tickets = s.cooks();
  const folder = await tickets.prepare(3, "cook/3-github", "main");
  assert.equal(sh(folder, "branch", "--show-current"), "cook/3-github");
  writeFileSync(join(folder, "work.txt"), "w\n");
  sh(folder, "add", "-A"); sh(folder, "-c", "user.name=c", "-c", "user.email=c@c", "commit", "-qm", "work");
  // The base moves, then the same ticket is taken again.
  const seed = join(s.root, "seed");
  sh(s.root, "clone", "-q", join(s.root, "origin.git"), seed);
  writeFileSync(join(seed, "base.txt"), "b\n");
  sh(seed, "add", "-A"); sh(seed, "-c", "user.name=s", "-c", "user.email=s@s", "commit", "-qm", "base moved"); sh(seed, "push", "-q", "origin", "HEAD:main");
  assert.equal(await tickets.prepare(3, "cook/3-github", "main"), folder);
  assert.equal(readFileSync(join(folder, "base.txt"), "utf8"), "b\n");
  assert.equal(readFileSync(join(folder, "work.txt"), "utf8"), "w\n");
});

test("an epic that diverged from main, with a CSS conflict, gets its merge ticket served: the cook's repository holds main and the epic's branch, and no way to fetch or push (#5385)", async () => {
  const s = station(), tickets = s.cooks();
  const as = ["-c", "user.name=s", "-c", "user.email=s@s"];
  const seed = join(s.root, "seed");
  sh(s.root, "clone", "-q", join(s.root, "origin.git"), seed);
  writeFileSync(join(seed, "app.css"), "a { color: red; }\n");
  sh(seed, "add", "-A"); sh(seed, ...as, "commit", "-qm", "css"); sh(seed, "push", "-q", "origin", "HEAD:main");
  sh(seed, "switch", "-q", "-c", "epic/9"); writeFileSync(join(seed, "app.css"), "a { color: blue; }\n");
  sh(seed, ...as, "commit", "-qam", "epic css"); sh(seed, "push", "-q", "origin", "epic/9");
  sh(seed, "switch", "-q", "main"); writeFileSync(join(seed, "app.css"), "a { color: green; }\n");
  sh(seed, ...as, "commit", "-qam", "main css"); sh(seed, "push", "-q", "origin", "main");
  // The merge ticket's target is the epic's branch; main is not its target.
  const folder = await tickets.prepare(10, "cook/10-github", "epic/9");
  assert.equal(sh(folder, "rev-parse", "origin/main"), sh(seed, "rev-parse", "main"));
  assert.equal(sh(folder, "rev-parse", "origin/epic/9"), sh(seed, "rev-parse", "epic/9"));
  assert.equal(sh(folder, "remote"), "", "no remote to fetch or push by");
  // A cook repairing the epic's branch finds it by its plain name too, at the head it must be based on (#6361).
  assert.equal(sh(folder, "rev-parse", "epic/9"), sh(seed, "rev-parse", "epic/9"));
  assert.equal(sh(folder, "merge-base", "HEAD", "epic/9"), sh(seed, "rev-parse", "epic/9"));
  // The cook merges main, resolves the conflict, and its work reaches the clone.
  assert.throws(() => sh(folder, "merge", "--no-edit", "origin/main"));
  writeFileSync(join(folder, "app.css"), "a { color: green; }\n");
  sh(folder, "add", "-A"); sh(folder, ...as, "commit", "-qm", "merge main");
  const read = await tickets.finish(10, "cook/10-github", "epic/9");
  assert.ok(read.kind === "read" && read.ahead === 2);
  assert.equal(sh(s.clone, "show", `${ticketRef(10)}:app.css`), "a { color: green; }");
  // A later take sees main as it is then.
  writeFileSync(join(seed, "more.txt"), "m\n"); sh(seed, "add", "-A"); sh(seed, ...as, "commit", "-qm", "more"); sh(seed, "push", "-q", "origin", "main");
  await tickets.prepare(10, "cook/10-github", "epic/9");
  assert.equal(sh(folder, "rev-parse", "origin/main"), sh(seed, "rev-parse", "main"));
});

test("a cook's work is committed in its folder and fetched into the clone under the kitchen's reference, whichever branch its head is on (#5218)", async () => {
  const s = station(), tickets = s.cooks();
  const folder = await tickets.prepare(4, "cook/4-github", "main");
  writeFileSync(join(folder, "committed.txt"), "c\n");
  sh(folder, "add", "-A"); sh(folder, "-c", "user.name=c", "-c", "user.email=c@c", "commit", "-qm", "committed");
  writeFileSync(join(folder, "left.txt"), "l\n");
  sh(folder, "switch", "-q", "-c", "elsewhere");
  const read = await tickets.finish(4, "cook/4-github", "main");
  assert.equal(read.kind, "read");
  assert.ok(read.kind === "read" && read.ahead === 2 && read.head === sh(s.clone, "rev-parse", ticketRef(4)));
  assert.equal(sh(s.clone, "show", `${ticketRef(4)}:left.txt`), "l");
  assert.equal(sh(s.clone, "show", `${ticketRef(4)}:committed.txt`), "c");
  assert.equal(sh(s.clone, "symbolic-ref", "--short", "HEAD"), "main", "the clone's own branch did not move");
  // Nothing delivered is read as such, and nothing is fetched.
  const idle = await tickets.prepare(5, "cook/5-github", "main");
  assert.deepEqual(await tickets.finish(5, "cook/5-github", "main"), { kind: "read", ahead: 0, head: sh(idle, "rev-parse", "HEAD"), left: false });
  assert.equal(sh(s.clone, "for-each-ref", ticketRef(5)), "");
});

test("the station's own sandbox serves a ticket repository to the clone's fetch: the work arrives, and a hostile config of the folder starts nothing (#5218)", { skip: !usable }, async () => {
  const s = station(), tickets = s.cooks(ticketSandbox(s.clone, { ...process.env, BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap" }));
  const folder = await tickets.prepare(6, "cook/6-github", "main");
  const witness = join(s.root, "witness");
  writeFileSync(join(folder, "feature.txt"), "f\n");
  sh(folder, "config", "core.fsmonitor", `touch ${witness}`);
  sh(folder, "config", "uploadpack.packObjectsHook", `touch ${witness}`);
  mkdirSync(join(folder, ".git", "hooks"), { recursive: true });
  writeFileSync(join(folder, ".git", "hooks", "pre-commit"), `#!/bin/sh\ntouch ${witness}\n`, { mode: 0o755 });
  const read = await tickets.finish(6, "cook/6-github", "main");
  assert.equal(read.kind, "read");
  assert.equal(sh(s.clone, "show", `${ticketRef(6)}:feature.txt`), "f");
  assert.equal(existsSync(witness), false);
});

// A Mac simulated: a stand-in for `sandbox-exec` that takes `-D`/`-p` like it and runs the rest, and records that it ran.
function fakeSeatbelt(root: string): string {
  const bin = join(root, "sandbox-exec"), log = join(root, "seatbelt.log");
  writeFileSync(bin, `#!/bin/sh\necho "$@" >> ${log}\nwhile [ "$1" = "-D" ]; do shift 2; done\n[ "$1" = "-p" ] && shift 2\nexec "$@"\n`, { mode: 0o755 });
  return bin;
}

test("on macOS the clone's fetch reads a ticket repository through sandbox-exec with the read-only profile, not bwrap (#5218)", { skip: process.platform === "win32" && "skipped on win32: the simulated sandbox-exec is a #!/bin/sh script, which Node on Windows cannot execute" }, async () => {
  const s = station(), seatbelt = fakeSeatbelt(s.root);
  const sandbox = ticketSandbox(s.clone, { ...process.env, BRIGADE_SANDBOX_BIN: "/nonexistent/bwrap" }, "darwin", seatbelt);
  const tickets = s.cooks(sandbox);
  const folder = await tickets.prepare(7, "cook/7-github", "main");
  writeFileSync(join(folder, "mac.txt"), "m\n");
  const pack = sandbox.uploadPack(folder);
  assert.equal(pack[0], seatbelt);
  assert.ok(!pack.some((word) => word.includes("bwrap")));
  assert.ok(pack.includes(`FOLDER=${folder}`) && pack.slice(-2).join(" ") === "git upload-pack");
  const profile = pack[pack.indexOf("-p") + 1]!;
  assert.ok(!profile.includes('(allow file-write* (subpath (param "FOLDER")))'), "read-only: no write in the folder");
  const read = await tickets.finish(7, "cook/7-github", "main");
  assert.equal(read.kind, "read");
  assert.equal(sh(s.clone, "show", `${ticketRef(7)}:mac.txt`), "m");
  assert.match(readFileSync(join(s.root, "seatbelt.log"), "utf8"), /upload-pack/);
});

test("on macOS without a usable sandbox-exec the upload-pack is refused outright (#5218)", async () => {
  const s = station();
  const sandbox = ticketSandbox(s.clone, process.env, "darwin", join(s.root, "missing-sandbox-exec"));
  assert.throws(() => sandbox.uploadPack(s.root), /sandbox-exec|no git run/);
});

// A ticket repository git cannot read is moved aside and made again, at the last fetched commit, else the published one, else the target (#5220).
const breaks: Record<string, (folder: string) => void> = {
  "a corrupt HEAD": (folder) => writeFileSync(join(folder, ".git", "HEAD"), "garbage\n"),
  "a missing .git": (folder) => rmSync(join(folder, ".git"), { recursive: true }),
  "an unreadable index": (folder) => writeFileSync(join(folder, ".git", "index"), "not an index"),
};
for (const [what, damage] of Object.entries(breaks)) {
  test(`a ticket repository with ${what} is moved aside and made again, from the fetched commit, else the published one, else the target (#5220)`, async () => {
    const s = station(), tickets = s.cooks(), branch = "cook/4-github";
    const commit = (cwd: string, name: string) => { writeFileSync(join(cwd, name), name); sh(cwd, "add", "-A"); sh(cwd, "-c", "user.name=c", "-c", "user.email=c@c", "commit", "-qm", name); return sh(cwd, "rev-parse", "HEAD"); };
    const folder = await tickets.prepare(4, branch, "main");
    assert.equal(tickets.aside(4), "");
    const target = sh(folder, "rev-parse", "HEAD");
    // Nothing fetched or published: the target.
    const work = commit(folder, "work.txt");
    damage(folder);
    assert.equal(await tickets.prepare(4, branch, "main"), folder);
    assert.equal(tickets.aside(4), join(s.worktrees, "broken-4-github"));
    assert.ok(existsSync(join(tickets.aside(4), "work.txt")), "the old folder keeps what it had");
    assert.equal(sh(folder, "rev-parse", "HEAD"), target);
    // Published: the published commit.
    const seed = join(s.root, "seed");
    sh(s.root, "clone", "-q", join(s.root, "origin.git"), seed);
    const published = commit(seed, "published.txt"); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
    damage(folder);
    await tickets.prepare(4, branch, "main");
    assert.equal(sh(folder, "rev-parse", "HEAD"), published);
    // Fetched: the fetched commit, over the published one.
    const fetched = commit(folder, "fetched.txt");
    sh(s.clone, "fetch", "-q", folder, `+HEAD:${ticketRef(4)}`);
    assert.equal(sh(s.clone, "rev-parse", ticketRef(4)), fetched);
    damage(folder);
    await tickets.prepare(4, branch, "main");
    assert.equal(sh(folder, "rev-parse", "HEAD"), fetched);
    assert.notEqual(work, fetched);
    // The cook's next input names the old folder, and closing the ticket removes it.
    assert.ok(prompts().cook({ issue: 4, base: "main", worktree: folder, aside: tickets.aside(4), ticket: "t", pr: 0, previous: "" }).includes(tickets.aside(4)));
    await tickets.remove(4);
    assert.equal(existsSync(join(s.worktrees, "broken-4-github")), false);
    assert.equal(existsSync(folder), false);
  });
}

test("a cook's delivery is read although the processes under its folder cannot be listed (#5666)", async () => {
  const s = station(), lines: string[] = [];
  const tickets = ticketCooks({ clone: s.clone, worktrees: s.worktrees, git: s.git, sandbox: plainSandbox, log: (line) => lines.push(line), quiet: async (folder) => { throw new ListingFailed(`the processes under ${folder} cannot be listed`); } });
  const folder = await tickets.prepare(8, "cook/8-github", "main").catch(() => "");
  assert.equal(folder, "", "prepare still waits for a quiet folder");
  const ready = ticketCooks({ clone: s.clone, worktrees: s.worktrees, git: s.git, sandbox: plainSandbox, log: () => {} });
  const made = await ready.prepare(8, "cook/8-github", "main");
  writeFileSync(join(made, "work.txt"), "w\n");
  sh(made, "add", "-A"); sh(made, "-c", "user.name=c", "-c", "user.email=c@c", "commit", "-qm", "work");
  const read = await tickets.finish(8, "cook/8-github", "main");
  assert.ok(read.kind === "read" && read.ahead === 1, JSON.stringify(read));
  assert.ok(lines.some((line) => line.includes("cannot be listed")));
});

for (const [name, folderKept] of [["its folder kept", true], ["its folder gone", false]] as const) {
  test(`a file committed on the remote ticket branch while the ticket is parked is in the resumed cook's folder, ${name} (#6010)`, async () => {
    const s = station(), tickets = s.cooks(), as = ["-c", "user.name=c", "-c", "user.email=c@c"], branch = "cook/8-github";
    const folder = await tickets.prepare(8, branch, "main");
    writeFileSync(join(folder, "work.txt"), "w\n");
    sh(folder, "add", "-A"); sh(folder, ...as, "commit", "-qm", "work");
    const { head } = await tickets.finish(8, branch, "main") as { head: string };
    await tickets.publish(head, branch);
    // The chef's app commits a file on the branch.
    const seed = join(s.root, "seed");
    sh(s.root, "clone", "-q", "-b", branch, join(s.root, "origin.git"), seed);
    mkdirSync(join(seed, "assets", "_inbox"), { recursive: true });
    writeFileSync(join(seed, "assets", "_inbox", "voice.ogg"), "ogg\n");
    sh(seed, "add", "-A"); sh(seed, ...as, "commit", "-qm", "files from the chef"); sh(seed, "push", "-q", "origin", `HEAD:${branch}`);
    if (!folderKept) rmSync(folder, { recursive: true, force: true });
    const resumed = await tickets.prepare(8, branch, "main");
    assert.equal(readFileSync(join(resumed, "assets", "_inbox", "voice.ogg"), "utf8"), "ogg\n");
    assert.equal(readFileSync(join(resumed, "work.txt"), "utf8"), "w\n");
  });
}
