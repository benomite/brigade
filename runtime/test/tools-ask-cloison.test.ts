// A cook in the real bwrap partition reads the kitchen's answer, which sits beside its worktree (`<worktree>.tools.json`).
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { posixOnly } from "./support/plateforme.ts";
import { kitchenEnclosure } from "../src/launch/kitchen-sandbox.ts";
import { answersOf, servePending } from "../src/tools/spool.ts";

const BWRAP = "/usr/bin/bwrap";
const usable = existsSync(BWRAP) && spawnSync(BWRAP, ["--ro-bind", "/", "/", "true"]).status === 0;

test("askTool inside the real cloison gets the kitchen's answer", { skip: !usable ? "needs a usable bwrap" : posixOnly("runs bwrap") }, async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ask-cloison-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = join(dir, "hidden", "state"), clone = join(state, "clone"), worktrees = join(dir, "worktrees"), worktree = join(worktrees, "5"), other = join(worktrees, "6");
  mkdirSync(join(clone, ".git", "objects"), { recursive: true });
  mkdirSync(other, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", worktree], { stdio: "ignore" });
  const enclosure = kitchenEnclosure({ env: { BRIGADE_SANDBOX_BIN: BWRAP, BRIGADE_SANDBOX_HIDDEN: join(dir, "hidden"), HOME: join(dir, "home"), TMPDIR: join(dir, "tmp") }, state, clone, worktrees, hosts: () => [], probes: { plateforme: "linux" } as never }, join(dir, "tmp"), true);
  assert.ok("wrap" in enclosure, JSON.stringify(enclosure));
  mkdirSync(join(dir, "home"), { recursive: true });
  mkdirSync(join(dir, "tmp"), { recursive: true });
  const ask = join(process.cwd(), "src/tools/ask.ts");
  const run = enclosure.wrap(process.execPath, [ask, "voice", "hello"], worktree, true);
  const served = new Set<string>();
  const kitchen = setInterval(() => void servePending(worktree, async () => ({ ok: true, exit: 0, output: "spoken", files: [] }), served), 20);
  t.after(() => clearInterval(kitchen));
  // Asynchronous: the kitchen's timer must run while the cook waits.
  const done = await new Promise<{ out: string; code: number | null }>((resolve) => {
    let out = "";
    const child = spawn(run.commande, run.args, { cwd: worktree, env: { ...process.env, PATH: process.env.PATH ?? "" } });
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    child.on("close", (code) => (clearTimeout(timer), resolve({ out, code })));
  });
  assert.equal(done.code, 0, done.out);
  assert.match(done.out, /spoken/);
  assert.ok(existsSync(answersOf(worktree)));
});
