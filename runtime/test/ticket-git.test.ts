// The kitchen's git in a ticket repository, inside the enclosure (#5214, #5215): bwrap on Linux, Seatbelt on macOS.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GitTimeout } from "../src/worktree-git.ts";
import { seatbeltRefusal, ticketGit } from "../src/bac-a-sable/ticket-git.ts";
import { ENV_GIT } from "./outils.ts";

const mac = process.platform === "darwin";
const usable = mac ? seatbeltRefusal("/usr/bin/sandbox-exec") === null
  : process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })();
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", stdio: "pipe" }).trim();

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ticket-git-")));
  const clone = join(root, "clone"), wt = join(root, "wt"), dir = join(wt, "1-github"), sibling = join(wt, "2-github");
  sh(root, "init", "-q", "-b", "main", clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init");
  mkdirSync(sibling, { recursive: true });
  sh(root, "init", "-q", "-b", "main", dir);
  writeFileSync(join(dir, ".git", "objects", "info", "alternates"), join(clone, ".git", "objects") + "\n");
  sh(dir, "update-ref", "refs/heads/main", sh(clone, "rev-parse", "HEAD"));
  sh(dir, "reset", "-q", "--hard", "main");
  return { root, clone, wt, dir, sibling };
}
const sandboxSh = (clone: string, dir: string, script: string, write = true) =>
  ticketGit(clone, write, { env: { ...process.env, BRIGADE_GIT_LIMIT_SECONDS: "20" } })(dir, ["-c", `alias.x=!${script}`, "x"]);

test("the runner works in the ticket repository, with the clone's objects", { skip: !usable }, async () => {
  const t = setup(), git = ticketGit(t.clone, true);
  assert.equal((await git(t.dir, ["show", "HEAD:a.txt"])), "a\n");
  writeFileSync(join(t.dir, "b.txt"), "b\n");
  await git(t.dir, ["add", "-A"]);
  await git(t.dir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "b"]);
  assert.match(await git(t.dir, ["log", "--format=%s"]), /^b\ninit\n$/);
});

test("it writes nowhere but in dir: not in the clone, a sibling folder, or outside", { skip: !usable }, async () => {
  const t = setup();
  for (const path of [join(t.clone, "x"), join(t.clone, "config"), join(t.clone, ".git", "hooks", "x"), join(t.clone, ".git", "objects", "x"), join(t.sibling, "x"), join(t.root, "x"), "/etc/x"]) {
    await assert.rejects(sandboxSh(t.clone, t.dir, `echo 1 > '${path}'`), `wrote ${path}`);
    assert.equal(existsSync(path), false);
  }
  await sandboxSh(t.clone, t.dir, `echo 1 > '${join(t.dir, "ok")}'`);
  assert.equal(readFileSync(join(t.dir, "ok"), "utf8"), "1\n");
});

test("the clone shows only its objects, and the other tickets' folders nothing", { skip: !usable }, async () => {
  const t = setup();
  writeFileSync(join(t.sibling, "secret"), "s");
  if (mac) {
    // Seatbelt denies a read, it does not empty the folder: the files are refused, the objects read.
    await assert.rejects(sandboxSh(t.clone, t.dir, `cat '${join(t.clone, "a.txt")}'`));
    await assert.rejects(sandboxSh(t.clone, t.dir, `cat '${join(t.clone, ".git", "config")}'`));
    await assert.rejects(sandboxSh(t.clone, t.dir, `ls '${join(t.clone, ".git", "hooks")}'`));
  } else {
    assert.equal((await sandboxSh(t.clone, t.dir, `ls -A '${t.clone}' '${t.clone}/.git'`)).trim(), `${t.clone}:\n.git\n\n${t.clone}/.git:\nobjects`);
    assert.equal(existsSync(join(t.clone, "a.txt")), true);
  }
  await assert.rejects(sandboxSh(t.clone, t.dir, `cat '${join(t.sibling, "secret")}'`));
});

test("with write false, a write in dir fails", { skip: !usable }, async () => {
  const t = setup();
  await assert.rejects(sandboxSh(t.clone, t.dir, `echo 1 > '${join(t.dir, "ok")}'`, false));
  assert.equal(existsSync(join(t.dir, "ok")), false);
  assert.equal((await ticketGit(t.clone, false)(t.dir, ["show", "HEAD:a.txt"])), "a\n");
});

test("it reaches no network address", { skip: !usable }, async () => {
  const t = setup();
  if (!mac) {
    const out = await sandboxSh(t.clone, t.dir, "tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d ' ' | tr '\\n' ' '");
    assert.equal(out.trim(), "lo");
  }
  await assert.rejects(sandboxSh(t.clone, t.dir, "exec 3<>/dev/tcp/127.0.0.1/22"));
});

test("a hook or fsmonitor planted in dir never runs outside the enclosure", { skip: !usable }, async () => {
  const t = setup(), witness = join(t.dir, "witness");
  const program = join(t.dir, "prog.sh");
  writeFileSync(program, `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  mkdirSync(join(t.dir, ".git", "hooks"), { recursive: true });
  writeFileSync(join(t.dir, ".git", "hooks", "pre-commit"), `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  writeFileSync(join(t.dir, ".git", "config"), readFileSync(join(t.dir, ".git", "config"), "utf8") + `[core]\n\tfsmonitor = ${program}\n\thooksPath = ${join(t.dir, ".git", "hooks")}\n`);
  const git = ticketGit(t.clone, true);
  writeFileSync(join(t.dir, "b.txt"), "b\n");
  await git(t.dir, ["status"]);
  await git(t.dir, ["add", "-A"]);
  await git(t.dir, ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "b"]);
  assert.equal(existsSync(witness), false);
});

test("a command that outlives its limit throws GitTimeout", { skip: !usable }, async () => {
  const t = setup();
  const git = ticketGit(t.clone, true, { limits: { local: 300, network: 1500 } });
  await assert.rejects(git(t.dir, ["-c", "alias.x=!sleep 30", "x"]), GitTimeout);
});

test("a Mac without a usable sandbox refuses the step: git never runs bare", async () => {
  const t = setup(), witness = join(t.dir, "witness");
  const git = ticketGit(t.clone, true, { platform: "darwin", bin: join(t.root, "no-sandbox-exec") });
  await assert.rejects(git(t.dir, ["-c", `alias.x=!touch '${witness}'`, "x"]), /no git run: on macOS .* not usable/);
  await assert.rejects(git(t.dir, ["status"]), /no git run/);
  assert.equal(existsSync(witness), false);
});

test("git runs in the ticket folder, not in the runtime's current folder", { skip: !usable }, async () => {
  const t = setup();
  assert.equal((await ticketGit(t.clone, true)(t.dir, ["rev-parse", "--show-toplevel"])).trim(), t.dir);
});
