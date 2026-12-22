// The pass's tool runs in a folder it has just made, which has no `node_modules` (#5981): the dependencies are installed first, outside the enclosure, never with a script.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { proofRun } from "../../src/bac-a-sable/proof-run.ts";
import { PROOF_DIR } from "../../src/design/proof.ts";

const noSh = process.platform === "win32" && "skipped on win32: the stand-in enclosure, npm and tool are #!/bin/sh scripts, which Node on Windows cannot execute";
const script = (path: string, body: string) => { writeFileSync(path, `#!/bin/sh\n${body}\n`); chmodSync(path, 0o755); };

function setup() {
  const root = mkdtempSync(join(tmpdir(), "proof-install-")), clone = join(root, "clone"), folder = join(root, "wt", "base-1");
  mkdirSync(join(clone, "objects"), { recursive: true });
  mkdirSync(join(folder, "scripts", "tool"), { recursive: true });
  mkdirSync(join(folder, "app"), { recursive: true });
  for (const dir of ["scripts/tool", "app"]) { writeFileSync(join(folder, dir, "package-lock.json"), `{"lock":"${dir}"}`); writeFileSync(join(folder, dir, "package.json"), "{}"); }
  const log = join(root, "log");
  // The enclosure: runs what follows `--`. The npm: records its arguments and the proxy it was given, and makes node_modules.
  script(join(root, "bwrap"), `echo "tool" >> ${log}; while [ "$1" != "--" ]; do shift; done; shift; exec "$@"`);
  script(join(root, "npm"), `echo "npm $* proxy=$HTTPS_PROXY npmrc=$(ls -A | grep -c "^\\.npmrc") cfg=$(env | grep -ci '^npm_config')" >> ${log}; mkdir -p node_modules`);
  // The tool fails unless its dependencies are already there when it runs.
  script(join(folder, "scripts", "tool", "outil.sh"), `cd "$BRIGADE_WORKTREE"; [ -d scripts/tool/node_modules ] && [ -d app/node_modules ] || { echo "no node_modules" >&2; exit 3; }; mkdir -p "$3"; echo png > "$3/a.png"`);
  const env = { PATH: process.env.PATH, BRIGADE_SANDBOX_BIN: join(root, "bwrap"), BRIGADE_NPM_BIN: join(root, "npm") };
  const tool = { name: "capture", command: "scripts/tool/outil.sh capture", hosts: [], capability: "navigateur-headless" };
  return { clone, folder, log, env, tool, run: proofRun(clone, env, "linux") };
}

test("a folder with no node_modules: the dependencies are installed, without scripts and through the gate, before the tool runs", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: ".claude/brigade/worktree-setup.sh", hosts: ["registry.npmjs.org"] };
  assert.equal(await s.run(s.folder, s.tool, npm), null);
  const lines = readFileSync(s.log, "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0] as string, /^npm ci --ignore-scripts --userconfig \S+user\.npmrc --globalconfig \S+ proxy=http:\/\/127\.0\.0\.1:\d+ npmrc=0 cfg=0$/);
  assert.match(lines[1] as string, /^npm ci --ignore-scripts .* npmrc=0 cfg=0$/);
  assert.equal(lines[2], "tool");
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
});

test("no npm-install tool declared: the pass says why and the tool does not run", { skip: noSh }, async () => {
  const s = setup();
  const said = await s.run(s.folder, s.tool, undefined);
  assert.match(said as string, /declares no `npm-install` tool/);
  assert.equal(existsSync(s.log), false);
});

test("an install that fails says so, and the tool does not run", { skip: noSh }, async () => {
  const s = setup();
  script(join(s.folder, "..", "..", "npm"), `echo "E404 not found" >&2; exit 1`);
  const said = await s.run(s.folder, s.tool, { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] });
  assert.match(said as string, /installing the dependencies of scripts\/tool failed: npm exited with 1: E404/);
  assert.equal(existsSync(s.log), false);
});

test("a hostile delivery: its .npmrc has no effect, and a lockfile that resolves outside the npm-install hosts is refused before npm runs", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] }, marker = join(s.folder, "..", "..", "marker");
  script(join(s.folder, "..", "..", "git"), `touch ${marker}`);
  writeFileSync(join(s.folder, "scripts", "tool", ".npmrc"), `git=${join(s.folder, "..", "..", "git")}\nnoproxy=*\n`);
  writeFileSync(join(s.folder, "scripts", "tool", "package.json"), "{}");
  writeFileSync(join(s.folder, "scripts", "tool", "package-lock.json"), JSON.stringify({ packages: { "node_modules/x": { resolved: "git+ssh://example.com/x.git" } } }));
  const said = await s.run(s.folder, s.tool, npm);
  assert.match(said as string, /resolves `git\+ssh:\/\/example.com\/x.git` outside the hosts of `npm-install`/);
  assert.equal(existsSync(marker), false);
  assert.equal(existsSync(s.log), false);
  // The same entry written so that a regex misses it, a link, a git spec in package.json, and a file that is not JSON: all refused, npm never runs.
  const lock = join(s.folder, "scripts", "tool", "package-lock.json"), pkg = join(s.folder, "scripts", "tool", "package.json");
  for (const text of ['{"packages":{"a":{"resolved" : "git+ssh://example.com/x.git"}}}', '{"packages":{"a":{"resolve\\u0064": "git+ssh://example.com/x.git"}}}', '{"packages":{"a":{"link":true}}}', "not json"]) {
    writeFileSync(lock, text);
    assert.match(await s.run(s.folder, s.tool, npm) as string, /outside the hosts of `npm-install`|failed: .*JSON/);
  }
  writeFileSync(lock, '{"packages":{}}');
  for (const spec of ["git+ssh://example.com/x.git", "github:a/b", "a/b", "file:../x", "http://example.com/x.tgz"]) {
    writeFileSync(pkg, JSON.stringify({ dependencies: { x: spec } }));
    assert.match(await s.run(s.folder, s.tool, npm) as string, /outside the hosts of `npm-install`/);
  }
  writeFileSync(pkg, JSON.stringify({ dependencies: { x: "^1.0.0", y: "npm:@s/y@2" }, scripts: { t: "node a/b.js" } }));
  assert.equal(existsSync(marker), false);
  assert.equal(existsSync(s.log), false);
  // Resolved on an allowed host: npm runs in a folder that holds no .npmrc, and the tool then runs.
  writeFileSync(join(s.folder, "scripts", "tool", "package-lock.json"), JSON.stringify({ packages: { "node_modules/x": { resolved: "https://registry.npmjs.org/x/-/x-1.tgz" } } }));
  assert.equal(await s.run(s.folder, s.tool, npm), null);
  assert.match(readFileSync(s.log, "utf8"), /npmrc=0 cfg=0/);
  assert.equal(existsSync(marker), false);
});

test("the real npm accepts the install's config files and installs an empty lockfile", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] };
  for (const dir of ["scripts/tool", "app"]) {
    writeFileSync(join(s.folder, dir, "package.json"), '{"name":"x","version":"1.0.0"}');
    writeFileSync(join(s.folder, dir, "package-lock.json"), '{"name":"x","version":"1.0.0","lockfileVersion":3,"requires":true,"packages":{"":{"name":"x","version":"1.0.0"}}}');
  }
  const { BRIGADE_NPM_BIN: _stub, ...env } = s.env;
  assert.equal(await proofRun(s.clone, env, "linux")(s.folder, s.tool, npm), null);
  assert.ok(existsSync(join(s.folder, "app", "node_modules")));
});

test("a project with a worktree setup: the base's script prepares the folder as a cook's worktree, never the delivery's own, and the tool then runs (#6116)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: ".claude/brigade/worktree-setup.sh", hosts: ["registry.npmjs.org"] };
  const base = join(s.folder, "..", "base");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  mkdirSync(join(s.folder, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup $1 $2" >> ${s.log}; mkdir -p "$2/engine" "$2/scripts/tool/node_modules" "$2/app/node_modules"; touch "$2/engine/godot"`);
  script(join(s.folder, ".claude", "brigade", "worktree-setup.sh"), `echo "HOSTILE" >> ${s.log}`);
  script(join(s.folder, "scripts", "tool", "outil.sh"), `[ -f "$BRIGADE_WORKTREE/engine/godot" ] || { echo "Godot not found" >&2; exit 4; }; mkdir -p "$3"; echo png > "$3/a.png"`);
  assert.equal(await s.run(s.folder, s.tool, npm, { from: base, issue: 7 }), null);
  const lines = readFileSync(s.log, "utf8").trim().split("\n");
  assert.equal(lines.length, 3, lines.join("\n"));
  assert.equal(lines[0], "tool"); // the setup runs in the enclosure too
  assert.match(lines[1] as string, /^setup 7 \S+base-1$/);
  assert.equal(lines[2], "tool");
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "no network" >&2; exit 5`);
  assert.match(await s.run(s.folder, s.tool, npm, { from: base, issue: 7 }) as string, /preparing the folder failed: the project's worktree setup exited with 5 \[it ran \d+ s; slowest step: “no network”, \d+ s\]: no network/);
});

test("a setup that skips npm ci leaves the tool's dependencies to the pass; one that installed them is not installed twice (#6221)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] }, base = join(s.folder, "..", "base");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup" >> ${s.log}`);
  assert.equal(await s.run(s.folder, s.tool, npm, { from: base, issue: 7 }), null);
  assert.deepEqual(readFileSync(s.log, "utf8").trim().split("\n").map((l) => l.split(" ")[0]), ["tool", "setup", "npm", "npm", "tool"]);
  const twice = setup();
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup" >> ${twice.log}; mkdir -p "$2/scripts/tool/node_modules" "$2/app/node_modules"`);
  assert.equal(await twice.run(twice.folder, twice.tool, npm, { from: base, issue: 7 }), null);
  assert.equal(readFileSync(twice.log, "utf8").includes("npm "), false);
});

test("the delivery's folder gets the base's node_modules when its package files are the base's own bytes, and installs its own when they differ (#6238)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] }, base = join(s.folder, "..", "base");
  for (const dir of ["scripts/tool", "app"]) {
    mkdirSync(join(base, dir, "node_modules"), { recursive: true });
    writeFileSync(join(base, dir, "node_modules", "dep.js"), "x");
    for (const file of ["package.json", "package-lock.json"]) writeFileSync(join(base, dir, file), readFileSync(join(s.folder, dir, file)));
  }
  assert.equal(await s.run(s.folder, s.tool, npm, { from: base, issue: 7 }), null);
  assert.equal(readFileSync(join(s.folder, "app", "node_modules", "dep.js"), "utf8"), "x");
  assert.equal(readFileSync(s.log, "utf8").includes("npm "), false, "no install: both sides run on the same modules");
  const other = setup();
  writeFileSync(join(other.folder, "app", "package.json"), '{"dependencies":{"a":"1"}}');
  assert.equal(await other.run(other.folder, other.tool, npm, { from: base, issue: 7 }), null);
  assert.equal(existsSync(join(other.folder, "app", "node_modules", "dep.js")), false, "a changed package.json is installed on its own");
  assert.equal(existsSync(join(other.folder, "scripts", "tool", "node_modules", "dep.js")), true);
});

test("a workspaces project's delivery gets every node_modules the base has under a dependency folder, before its setup skips `npm ci` and its tool runs (#6244)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] }, base = join(s.folder, "..", "base");
  const nested = ["app/node_modules", "app/apps/back-office/node_modules", "app/packages/theme/node_modules", "scripts/tool/node_modules"];
  for (const dir of ["scripts/tool", "app"]) for (const file of ["package.json", "package-lock.json"]) { mkdirSync(join(base, dir), { recursive: true }); writeFileSync(join(base, dir, file), readFileSync(join(s.folder, dir, file))); }
  for (const dir of [...nested, "app/apps/gone/node_modules"]) { mkdirSync(join(base, dir), { recursive: true }); writeFileSync(join(base, dir, "dep.js"), dir); }
  for (const dir of ["app/apps/back-office", "app/packages/theme"]) mkdirSync(join(s.folder, dir), { recursive: true });
  // The project's setup installs nothing once app/node_modules is there; the tool dies on a workspace's missing module, as Node would.
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `[ -d "$2/app/node_modules" ] && exit 0; echo "setup npm ci" >> ${s.log}`);
  script(join(s.folder, "scripts", "tool", "outil.sh"), `cd "$BRIGADE_WORKTREE"; for f in ${nested.map((dir) => `${dir}/dep.js`).join(" ")}; do [ -f "$f" ] || { echo "ERR_MODULE_NOT_FOUND $f" >&2; exit 3; }; done; mkdir -p "$3"; echo png > "$3/a.png"`);
  assert.equal(await s.run(s.folder, s.tool, npm, { from: base, issue: 7 }), null, "the tool finds every workspace's modules and draws its screens");
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
  for (const dir of nested) assert.equal(readFileSync(join(s.folder, dir, "dep.js"), "utf8"), dir);
  assert.equal(existsSync(join(s.folder, "app", "apps", "gone")), false, "a workspace the delivery does not have is not made for it");
  assert.equal(existsSync(s.log) && readFileSync(s.log, "utf8").includes("npm"), false, "nothing installed: both sides run on the same modules");
});

test("a setup that took minutes runs once for a base: the next folder gets what it made, and a failed setup says how long it ran and which step was slow (#6216)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: ".claude/brigade/worktree-setup.sh", hosts: ["registry.npmjs.org"] };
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
  assert.equal(await s.run(base, s.tool, npm, { from: base, issue: 7 }), null);
  assert.equal(await s.run(other, s.tool, npm, { from: base, issue: 8 }), null, "the delivery's folder gets the engine the base's setup made");
  assert.equal(readFileSync(s.log, "utf8").split("\n").filter((line) => line === "setup").length, 2, "the delivery's setup runs again, from what the base's made");
  assert.ok(existsSync(join(other, "ignored", "cache")), "an ignored file the setup made is kept");
  assert.equal(existsSync(join(other, "old.txt")), false, "a source file the delivery deleted stays absent: only what the setup made is put back");
  git(main, "commit", "-q", "--allow-empty", "-m", "next");
  git(base, "checkout", "-q", "--detach", git(main, "rev-parse", "HEAD").toString().trim());
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "fetching engine"; sleep 1; echo "building" >&2; exit 2`);
  assert.match(await s.run(other, s.tool, npm, { from: base, issue: 8 }) as string, /exited with 2 \[it ran \d+ s; slowest step: “fetching engine”, 1 s\]/, "a new base runs its own setup, and says which step was slow");
});

const noBwrap = (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return false; } catch { return "skipped: bubblewrap does not run here"; } })();

test("the project's setup runs in the tool's enclosure: it writes in its folder, and a write outside it fails the preparation (#6116)", { skip: noBwrap }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] }, base = join(s.folder, "..", "base"), outside = join(s.folder, "..", "outside");
  const { BRIGADE_SANDBOX_BIN: _stub, ...env } = s.env, run = proofRun(s.clone, env, "linux");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(s.folder, "scripts", "tool", "outil.sh"), `mkdir -p "$3"; echo png > "$3/a.png"`);
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `touch "$2/engine"`);
  assert.equal(await run(s.folder, s.tool, npm, { from: base, issue: 7 }), null);
  assert.ok(existsSync(join(s.folder, "engine")));
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `touch "${outside}"`);
  assert.match(await run(s.folder, s.tool, npm, { from: base, issue: 7 }) as string, /preparing the folder failed: the project's worktree setup exited with 1/);
  assert.equal(existsSync(outside), false);
});

test("a tool that needs a screen gets a virtual display inside the enclosure, whatever it draws with; without one it runs as it is", { skip: noSh }, async () => {
  const s = setup(), bin = join(s.clone, "..", "bin");
  mkdirSync(bin);
  script(join(bin, "xvfb-run"), `echo "xvfb $*" >> ${s.log}; while [ "$1" != "-s" ]; do shift; done; shift 2; DISPLAY=:99 exec "$@"`);
  const shown = { ...s.env, PATH: `${bin}:${process.env.PATH}` }, npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] };
  assert.equal(await proofRun(s.clone, shown, "linux")(s.folder, s.tool, npm), null);
  assert.match(readFileSync(s.log, "utf8"), /xvfb -a -s -screen 0 1280x720x24 -nolisten tcp .*outil\.sh capture --gallery \.brigade-proof/);
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
});

const realBwrap = process.platform === "linux" && existsSync("/usr/bin/bwrap") && spawnSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }).status === 0 ? null : "skipped: no working bwrap here";

test("in the real enclosure /tmp is private and writable, and the folder under /tmp stays writable", { skip: noSh || (realBwrap ?? false) }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] };
  script(join(s.folder, "scripts", "tool", "outil.sh"), `mkdir -p /tmp/.X11-unix && touch /tmp/.X99-lock || { id; ls -ld /tmp; grep " /tmp " /proc/self/mountinfo; exit 4; } >&2; mkdir -p "$3"; echo png > "$3/a.png"`);
  const { BRIGADE_SANDBOX_BIN: _stub, ...env } = s.env;
  assert.equal(await proofRun(s.clone, env, "linux")(s.folder, s.tool, npm), null);
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
  assert.equal(existsSync("/tmp/.X99-lock"), false);
});

test("a real Xvfb starts in the real enclosure", { skip: noSh || (realBwrap ?? false) || (spawnSync("sh", ["-c", "command -v Xvfb xvfb-run"]).status === 0 ? false : "skipped: Xvfb is not installed") }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] };
  script(join(s.folder, "scripts", "tool", "outil.sh"), `[ -n "$DISPLAY" ] || exit 5; mkdir -p "$3"; echo png > "$3/a.png"`);
  const { BRIGADE_SANDBOX_BIN: _stub, ...env } = s.env;
  assert.equal(await proofRun(s.clone, env, "linux")(s.folder, s.tool, npm), null);
  assert.ok(existsSync(join(s.folder, PROOF_DIR, "a.png")));
});

test("on Linux the tool's TMPDIR is the private /tmp, where a bundled browser finds its fonts (#6225)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] };
  script(join(s.folder, "scripts", "tool", "outil.sh"), `echo "$TMPDIR" > "$BRIGADE_WORKTREE/tmpdir"; mkdir -p "$3"; echo png > "$3/a.png"`);
  assert.equal(await proofRun(s.clone, s.env, "linux")(s.folder, s.tool, npm), null);
  assert.equal(readFileSync(join(s.folder, "tmpdir"), "utf8").trim(), "/tmp");
});

test("on a station with gates, the setup and npm go through the project's gate, never one opened in the station that reaches nothing (#6229)", { skip: noSh }, async () => {
  const s = setup(), npm = { name: "npm-install", command: "x", hosts: ["registry.npmjs.org"] }, base = join(s.folder, "..", "base");
  mkdirSync(join(base, ".claude", "brigade"), { recursive: true });
  script(join(base, ".claude", "brigade", "worktree-setup.sh"), `echo "setup proxy=$HTTPS_PROXY" >> ${s.log}`);
  assert.equal(await proofRun(s.clone, s.env, "linux", () => 4242)(s.folder, s.tool, npm, { from: base, issue: 7 }), null);
  const proxies = readFileSync(s.log, "utf8").match(/proxy=\S*/g);
  assert.deepEqual(proxies, ["proxy=http://127.0.0.1:4242", "proxy=http://127.0.0.1:4242", "proxy=http://127.0.0.1:4242"], "the setup and both npm ci use the gate of portes.json");
  const alone = setup();
  assert.equal(await proofRun(alone.clone, alone.env, "linux", () => null)(alone.folder, alone.tool, npm), null);
  assert.doesNotMatch(readFileSync(alone.log, "utf8"), /proxy=http:\/\/127\.0\.0\.1:4242/, "a station with no gate for the project opens one for the npm-install hosts");
});
