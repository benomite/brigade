// A cook in the real bwrap partition reads the whole logs of its red CI, which the kitchen wrote beside its worktree (#6330).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { posixOnly } from "./support/plateforme.ts";
import { kitchenEnclosure } from "../src/launch/kitchen-sandbox.ts";
import { ciLogsDir } from "../src/ci/ci-logs.ts";

const BWRAP = "/usr/bin/bwrap";
const usable = existsSync(BWRAP) && spawnSync(BWRAP, ["--ro-bind", "/", "/", "true"]).status === 0;

test("a cook inside the real cloison reads its red CI's log files, read-only; a pass gets none (#6330)", { skip: !usable ? "needs a usable bwrap" : posixOnly("runs bwrap") }, (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ci-cloison-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = join(dir, "hidden", "state"), clone = join(state, "clone"), worktrees = join(dir, "worktrees"), worktree = join(worktrees, "5");
  mkdirSync(join(clone, ".git", "objects"), { recursive: true });
  for (const one of ["home", "tmp"]) mkdirSync(join(dir, one), { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", worktree], { stdio: "ignore" });
  mkdirSync(ciLogsDir(worktree));
  const file = join(ciLogsDir(worktree), "gates.log");
  writeFileSync(file, "== Run GUT ==\n    [Failed]:  expected 3 to equal 5\n");
  const enclosure = kitchenEnclosure({ env: { BRIGADE_SANDBOX_BIN: BWRAP, BRIGADE_SANDBOX_HIDDEN: join(dir, "hidden"), HOME: join(dir, "home"), TMPDIR: join(dir, "tmp") }, state, clone, worktrees, hosts: () => [], probes: { plateforme: "linux" } as never }, join(dir, "tmp"), true);
  assert.ok("wrap" in enclosure, JSON.stringify(enclosure));
  const run = (write: boolean, script: string) => { const one = enclosure.wrap("/bin/sh", ["-c", script], worktree, write); return spawnSync(one.commande, one.args, { cwd: worktree, encoding: "utf8" }); };
  const read = run(true, `cat '${file}'`);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /\[Failed\]:  expected 3 to equal 5/);
  assert.notEqual(run(true, `echo x >> '${file}'`).status, 0, "the cook cannot change its logs");
  assert.notEqual(run(false, `cat '${file}'`).status, 0, "a read-only launch (the pass) gets no cook's logs");
});
