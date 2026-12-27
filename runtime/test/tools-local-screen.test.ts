import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runLocal } from "../src/tools/local.ts";

const skip = process.platform === "win32" && "skipped on win32: the stand-in xvfb-run and tool are #!/bin/sh scripts";

function worktreeWithTool(declaration: object) {
  const root = mkdtempSync(join(tmpdir(), "local-screen-")), worktree = join(root, "wt"), bin = join(root, "bin");
  mkdirSync(join(worktree, ".brigade"), { recursive: true });
  mkdirSync(join(worktree, "tools"), { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(worktree, ".brigade/tools.json"), JSON.stringify({ tools: [{ name: "zones", command: "tools/zones.sh", hosts: [], ...declaration }] }));
  const script = (path: string, body: string) => { writeFileSync(path, `#!/bin/sh\n${body}\n`); chmodSync(path, 0o755); };
  script(join(bin, "xvfb-run"), `while [ "$1" != "-s" ]; do shift; done; shift 2; DISPLAY=:99 exec "$@"`);
  script(join(worktree, "tools/zones.sh"), `[ -n "$DISPLAY" ] || exit 7; mkdir -p "$1"; echo drawn > "$1/zone.png"`);
  return { root, worktree, bin };
}

test("a cook runs a tool that declares a display from its worktree and the render lands in the worktree: the window comes from a virtual screen, not from the cook's sandbox (#6464)", { skip }, (t) => {
  const { root, worktree, bin } = worktreeWithTool({ display: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const before = { PATH: process.env.PATH, DISPLAY: process.env.DISPLAY };
  process.env.PATH = `${bin}:${process.env.PATH}`;
  delete process.env.DISPLAY;
  t.after(() => { process.env.PATH = before.PATH; if (before.DISPLAY !== undefined) process.env.DISPLAY = before.DISPLAY; });
  assert.equal(runLocal(worktree, "zones", ["docs/captures/6464"]), 0);
  assert.equal(readFileSync(join(worktree, "docs/captures/6464/zone.png"), "utf8"), "drawn\n");
});

test("a tool that does not declare a display is run as it is, with no screen given (#6464)", { skip }, (t) => {
  const { root, worktree, bin } = worktreeWithTool({});
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const before = { PATH: process.env.PATH, DISPLAY: process.env.DISPLAY };
  process.env.PATH = `${bin}:${process.env.PATH}`;
  delete process.env.DISPLAY;
  t.after(() => { process.env.PATH = before.PATH; if (before.DISPLAY !== undefined) process.env.DISPLAY = before.DISPLAY; });
  assert.equal(runLocal(worktree, "zones", ["out"]), 7);
  assert.equal(existsSync(join(worktree, "out")), false);
});
