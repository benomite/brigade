import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { posixOnly } from "./support/plateforme.ts";
import { screenRun } from "../src/launch/index.ts";
import { runLocal } from "../src/tools/local.ts";
import { handlerFor } from "../src/tools/serve.ts";

const BWRAP = "/usr/bin/bwrap";
const usable = existsSync(BWRAP) && spawnSync(BWRAP, ["--ro-bind", "/", "/", "true"]).status === 0;
const real = spawnSync("sh", ["-c", "command -v xvfb-run && command -v Xvfb && command -v xauth"]).status === 0;
const skip = posixOnly("runs bwrap and xvfb-run") || (!usable && "needs a usable bwrap") || (!real && "needs xvfb-run, Xvfb and xauth");

const DRAW = `[ -n "$DISPLAY" ] || exit 7
[ -S "/tmp/.X11-unix/X\${DISPLAY#:}" ] || [ -n "$WAYLAND_DISPLAY" ] || { echo "no X socket for $DISPLAY"; exit 8; }
mkdir -p "$1"; echo "drawn on $DISPLAY" > "$1/zone.png"
echo "says $1"`;

function project(declaration: object = { display: true }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "local-screen-"))), clone = join(root, "clone"), worktree = join(root, "wt");
  for (const dir of [join(clone, ".brigade"), join(clone, "tools"), join(worktree, ".brigade"), join(worktree, "tools"), join(root, "hidden")]) mkdirSync(dir, { recursive: true });
  const declared = JSON.stringify({ tools: [{ name: "zones", command: "tools/zones.sh", hosts: [], ...declaration }] });
  for (const place of [clone, worktree]) {
    writeFileSync(join(place, ".brigade/tools.json"), declared);
    writeFileSync(join(place, "tools/zones.sh"), `#!/bin/sh\n${DRAW}\n`);
    chmodSync(join(place, "tools/zones.sh"), 0o755);
  }
  const git = (...a: string[]) => execFileSync("git", ["-C", clone, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "ignore" });
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-q", "-m", "x");
  return { root, clone, worktree, env: { PATH: process.env.PATH, BRIGADE_SANDBOX_BIN: BWRAP, BRIGADE_SANDBOX_HIDDEN: join(root, "hidden") } };
}

test("the kitchen draws a display tool for a cook on a real virtual screen inside the bwrap enclosure, and the render lands in the worktree (#6464)", { skip }, async (t) => {
  const { root, clone, worktree, env } = project();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = await handlerFor({ clone, base: "main", stateDir: join(root, "state"), screen: screenRun(clone, env), log: () => {} })("zones", ["docs/captures/6464"], worktree);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.match(readFileSync(join(worktree, "docs/captures/6464/zone.png"), "utf8"), /^drawn on :\d+/);
});

test("the cook's ask.ts leaves a display tool to the kitchen: in the cook's own sandbox it has no X socket (#6464)", { skip }, () => {
  const { root, worktree } = project();
  try {
    assert.equal(runLocal(worktree, "zones", ["out"]), null);
    assert.equal(existsSync(join(worktree, "out")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a tool that does not declare a display is still run by ask.ts itself, with no screen given (#6464)", { skip }, () => {
  const { root, worktree } = project({});
  try {
    const before = process.env.DISPLAY;
    delete process.env.DISPLAY;
    try { assert.equal(runLocal(worktree, "zones", ["out"]), 7); } finally { if (before !== undefined) process.env.DISPLAY = before; }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a display tool served by the kitchen hands its output and its exit code back to the cook (#6464)", { skip }, async (t) => {
  const { root, clone, worktree, env } = project();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const served = handlerFor({ clone, base: "main", stateDir: join(root, "state"), screen: screenRun(clone, env), log: () => {} });
  const drawn = await served("zones", ["out"], worktree);
  assert.equal(drawn.output.trim(), "says out");
  assert.equal(drawn.exit, 0);
  const refused = await handlerFor({ clone, base: "main", stateDir: join(root, "state"), screen: async (...call) => screenRun(clone, env)(...call).then((one) => ({ ...one, failed: "it exited with 3", exit: 3 })), log: () => {} })("zones", ["out"], worktree);
  assert.equal(refused.ok, false);
  assert.equal(refused.exit, 3);
  assert.equal(refused.output.trim(), "says out");
});
