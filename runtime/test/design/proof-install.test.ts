// The pass's tool runs in a folder the project's own worktree setup prepares, and nothing else does (#6341).
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { proofRun } from "../../src/bac-a-sable/proof-run.ts";
import { PROOF_DIR } from "../../src/design/proof.ts";
import { readTools } from "../../src/shared/tools-declaration.ts";

const noSh = process.platform === "win32" && "skipped on win32: the stand-in enclosure, and tool are #!/bin/sh scripts, which Node on Windows cannot execute";
const script = (path: string, body: string) => { writeFileSync(path, `#!/bin/sh\n${body}\n`); chmodSync(path, 0o755); };

function setup() {
  const root = mkdtempSync(join(tmpdir(), "proof-install-")), clone = join(root, "clone"), folder = join(root, "wt", "base-1");
  mkdirSync(join(clone, "objects"), { recursive: true });
  mkdirSync(join(folder, "scripts", "tool"), { recursive: true });
  mkdirSync(join(folder, "app"), { recursive: true });
  for (const dir of ["scripts/tool", "app"]) { writeFileSync(join(folder, dir, "package-lock.json"), `{"lock":"${dir}"}`); writeFileSync(join(folder, dir, "package.json"), "{}"); }
  const log = join(root, "log");
  // The enclosure: runs what follows `--`.
  script(join(root, "bwrap"), `echo "tool" >> ${log}; while [ "$1" != "--" ]; do shift; done; shift; exec "$@"`);
  script(join(folder, "scripts", "tool", "outil.sh"), `cd "$BRIGADE_WORKTREE"; mkdir -p "$3"; echo png > "$3/a.png"`);
  const env = { PATH: process.env.PATH, BRIGADE_SANDBOX_BIN: join(root, "bwrap") };
  const tool = { name: "capture", command: "scripts/tool/outil.sh capture", hosts: [], capability: "navigateur-headless", display: true as const };
  return { clone, folder, log, env, tool, run: proofRun(clone, env, "linux") };
}

test("a project whose setup installs nothing gets its tool run on the folder as it is: Brigade prepares nothing (#6341)", { skip: noSh }, async () => {
  const s = setup(), base = join(s.folder, "..", "base");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup" >> ${s.log}`);
  assert.equal(await s.run(s.folder, s.tool, { from: base, issue: 7 }), null);
  assert.deepEqual(readFileSync(s.log, "utf8").trim().split("\n"), ["tool", "setup", "tool"], "nothing runs between the setup and the tool");
  assert.equal(existsSync(join(s.folder, "app", "node_modules")), false);
  const none = setup();
  assert.equal(await none.run(none.folder, none.tool), null, "no setup at all: the tool runs at once");
  assert.deepEqual(readFileSync(none.log, "utf8").trim().split("\n"), ["tool"]);
});

test("a project with a worktree setup: the base's script prepares the folder as a cook's worktree, never the delivery's own, and the tool then runs (#6116)", { skip: noSh }, async () => {
  const s = setup();
  const base = join(s.folder, "..", "base");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  mkdirSync(join(s.folder, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup $1 $2" >> ${s.log}; mkdir -p "$2/engine" "$2/scripts/tool/node_modules" "$2/app/node_modules"; touch "$2/engine/godot"`);
  script(join(s.folder, ".claude", "brigade", "worktree-setup.sh"), `echo "HOSTILE" >> ${s.log}`);
  script(join(s.folder, "scripts", "tool", "outil.sh"), `[ -f "$BRIGADE_WORKTREE/engine/godot" ] || { echo "Godot not found" >&2; exit 4; }; mkdir -p "$3"; echo png > "$3/a.png"`);
  assert.equal(await s.run(s.folder, s.tool, { from: base, issue: 7 }), null);
  const lines = readFileSync(s.log, "utf8").trim().split("\n");
  assert.equal(lines.length, 3, lines.join("\n"));
  assert.equal(lines[0], "tool"); // the setup runs in the enclosure too
  assert.match(lines[1] as string, /^setup 7 \S+base-1$/);
  assert.equal(lines[2], "tool");
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "no network" >&2; exit 5`);
  assert.match(await s.run(s.folder, s.tool, { from: base, issue: 7 }) as string, /preparing the folder failed: the project's worktree setup exited with 5 \[it ran \d+ s; slowest step: “no network”, \d+ s\]: no network/);
});

test("a setup that took minutes runs once for a base: the next folder gets what it made, and a failed setup says how long it ran and which step was slow (#6216)", { skip: noSh }, async () => {
  const s = setup();
  const root = join(s.folder, "..", ".."), main = join(root, "main"), base = join(root, "wt", "base-2"), other = join(root, "wt", "review-2");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });
  mkdirSync(join(main, ".claude", "brigade"), { recursive: true });
  mkdirSync(join(main, "scripts", "tool"), { recursive: true });
  writeFileSync(join(main, "old.txt"), "source");
  writeFileSync(join(main, ".claude", "brigade", "worktree-setup.sh"), "x");
  writeFileSync(join(main, ".claude", "brigade", ".gitignore"), "");
  writeFileSync(join(main, ".gitignore"), "ignored/\n");
  writeFileSync(join(main, "scripts", "tool", "keep"), "");
  git(main, "init", "-q"); git(main, "add", "-A"); git(main, "commit", "-qm", "base");
  git(main, "worktree", "add", "-q", "--detach", base);
  mkdirSync(join(other, "scripts", "tool"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup" >> ${s.log}; mkdir -p "$2/engine" "$2/ignored"; touch "$2/engine/godot" "$2/ignored/cache"`);
  for (const dir of [base, other]) script(join(dir, "scripts", "tool", "outil.sh"), `[ -f "$BRIGADE_WORKTREE/engine/godot" ] || { echo "Godot not found" >&2; exit 4; }; mkdir -p "$3"; echo png > "$3/a.png"`);
  assert.equal(await s.run(base, s.tool, { from: base, issue: 7 }), null);
  assert.equal(await s.run(other, s.tool, { from: base, issue: 8 }), null, "the delivery's folder gets the engine the base's setup made");
  assert.equal(readFileSync(s.log, "utf8").split("\n").filter((line) => line === "setup").length, 2, "the delivery's setup runs again, from what the base's made");
  assert.ok(existsSync(join(other, "ignored", "cache")), "an ignored file the setup made is kept");
  assert.equal(existsSync(join(other, "old.txt")), false, "a source file the delivery deleted stays absent: only what the setup made is put back");
  git(main, "commit", "-q", "--allow-empty", "-m", "next");
  git(base, "checkout", "-q", "--detach", git(main, "rev-parse", "HEAD").toString().trim());
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "fetching engine"; sleep 1; echo "building" >&2; exit 2`);
  assert.match(await s.run(other, s.tool, { from: base, issue: 8 }) as string, /exited with 2 \[it ran \d+ s; slowest step: “fetching engine”, 1 s\]/, "a new base runs its own setup, and says which step was slow");
});

const noBwrap = (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return false; } catch { return "skipped: bubblewrap does not run here"; } })();

test("the project's setup runs in the tool's enclosure: it writes in its folder, and a write outside it fails the preparation (#6116)", { skip: noBwrap }, async () => {
  const s = setup(), base = join(s.folder, "..", "base"), outside = join(s.folder, "..", "outside");
  const { BRIGADE_SANDBOX_BIN: _stub, ...env } = s.env, run = proofRun(s.clone, env, "linux");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(s.folder, "scripts", "tool", "outil.sh"), `mkdir -p "$3"; echo png > "$3/a.png"`);
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `touch "$2/engine"`);
  assert.equal(await run(s.folder, s.tool, { from: base, issue: 7 }), null);
  assert.ok(existsSync(join(s.folder, "engine")));
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `touch "${outside}"`);
  assert.match(await run(s.folder, s.tool, { from: base, issue: 7 }) as string, /preparing the folder failed: the project's worktree setup exited with 1/);
  assert.equal(existsSync(outside), false);
});

test("a tool that needs a screen gets a virtual display inside the enclosure, whatever it draws with; without one it runs as it is", { skip: noSh }, async () => {
  const s = setup(), bin = join(s.clone, "..", "bin");
  mkdirSync(bin);
  script(join(bin, "xvfb-run"), `echo "xvfb $*" >> ${s.log}; while [ "$1" != "-s" ]; do shift; done; shift 2; DISPLAY=:99 exec "$@"`);
  const shown = { ...s.env, PATH: `${bin}:${process.env.PATH}` };
  assert.equal(await proofRun(s.clone, shown, "linux")(s.folder, s.tool), null);
  assert.match(readFileSync(s.log, "utf8"), /xvfb -a -s -screen 0 1280x720x24 -nolisten tcp .*outil\.sh capture --gallery \.brigade-proof/);
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
});

const realBwrap = process.platform === "linux" && existsSync("/usr/bin/bwrap") && spawnSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }).status === 0 ? null : "skipped: no working bwrap here";

test("in the real enclosure /tmp is private and writable, and the folder under /tmp stays writable", { skip: noSh || (realBwrap ?? false) }, async () => {
  const s = setup();
  script(join(s.folder, "scripts", "tool", "outil.sh"), `mkdir -p /tmp/.X11-unix && touch /tmp/.X99-lock || { id; ls -ld /tmp; grep " /tmp " /proc/self/mountinfo; exit 4; } >&2; mkdir -p "$3"; echo png > "$3/a.png"`);
  const { BRIGADE_SANDBOX_BIN: _stub, ...env } = s.env;
  assert.equal(await proofRun(s.clone, env, "linux")(s.folder, s.tool), null);
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
  assert.equal(existsSync("/tmp/.X99-lock"), false);
});

test("a real Xvfb starts in the real enclosure", { skip: noSh || (realBwrap ?? false) || (spawnSync("sh", ["-c", "command -v Xvfb xvfb-run"]).status === 0 ? false : "skipped: Xvfb is not installed") }, async () => {
  const s = setup();
  script(join(s.folder, "scripts", "tool", "outil.sh"), `[ -n "$DISPLAY" ] || exit 5; mkdir -p "$3"; echo png > "$3/a.png"`);
  const { BRIGADE_SANDBOX_BIN: _stub, ...env } = s.env;
  assert.equal(await proofRun(s.clone, env, "linux")(s.folder, s.tool), null);
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
});

test("on Linux the tool's TMPDIR is the private /tmp, where a bundled browser finds its fonts (#6225)", { skip: noSh }, async () => {
  const s = setup();
  script(join(s.folder, "scripts", "tool", "outil.sh"), `echo "$TMPDIR" > "$BRIGADE_WORKTREE/tmpdir"; mkdir -p "$3"; echo png > "$3/a.png"`);
  assert.equal(await proofRun(s.clone, s.env, "linux")(s.folder, s.tool), null);
  assert.equal(readFileSync(join(s.folder, "tmpdir"), "utf8").trim(), "/tmp");
});

test("on a station with gates, the setup goes through the project's gate, never one opened in the station that reaches nothing (#6229)", { skip: noSh }, async () => {
  const s = setup(), base = join(s.folder, "..", "base");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup proxy=$HTTPS_PROXY" >> ${s.log}`);
  assert.equal(await proofRun(s.clone, s.env, "linux", () => 4242)(s.folder, s.tool, { from: base, issue: 7 }), null);
  assert.deepEqual(readFileSync(s.log, "utf8").match(/proxy=\S*/g), ["proxy=http://127.0.0.1:4242"], "the setup uses the gate of portes.json");
  const alone = setup();
  assert.equal(await proofRun(alone.clone, alone.env, "linux", () => null)(alone.folder, alone.tool), null);
  assert.doesNotMatch(readFileSync(alone.log, "utf8"), /proxy=http:\/\/127\.0\.0\.1:4242/, "a station with no gate for the project opens one for the tool's hosts");
});

test("only a tool that declares `display` is given a screen; an undeclared one is not, whatever its name (#6346)", { skip: noSh }, async () => {
  const s = setup(), seen = join(s.folder, "..", "seen");
  // A stand-in enclosure that records what it is asked to run after `--`.
  script(join(s.folder, "..", "..", "bwrap"), `while [ "$1" != "--" ]; do shift; done; shift; echo "$*" >> ${seen}; exec "$@"`);
  const { display: _declared, ...undeclared } = s.tool;
  const ran = async (tool: typeof s.tool | typeof undeclared) => { await s.run(s.folder, tool); return (readFileSync(seen, "utf8").trim().split("\n").at(-1) as string).includes("xvfb-run"); };
  assert.equal(await ran({ ...undeclared, name: "godot" }), false);
  assert.equal(await ran({ ...s.tool, name: "capture" }), true);
});

test("`display` in the tools declaration is a boolean, and is kept only when true (#6346)", () => {
  const read = (display: unknown) => readTools(JSON.stringify({ tools: [{ name: "t", command: "tools/t.sh", display }] }));
  assert.equal(read(true).tools[0]?.display, true);
  assert.equal(read(false).tools[0]?.display, undefined);
  assert.equal(read("yes").tools.length, 0);
  assert.match(read("yes").problemes[0] as string, /`display` must be true or false/);
});
