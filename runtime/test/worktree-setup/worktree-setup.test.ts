import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Probes } from "../../src/sandbox/detection.ts";
import { launcherOf } from "../../src/launch/kitchen-launch.ts";
import { startRun } from "../../src/kitchen/runs.ts";
import { exportLines, withExports } from "../../src/worktree-setup/exports.ts";
import { WORKTREE_SETUP } from "../../src/worktree-setup/command.ts";
import { seatbeltBaseRules } from "../../src/shared/index.ts";
import { posixOnly } from "../support/plateforme.ts";

const CALIBRATION = { model: "sonnet", effort: "low" };
const LINUX: Probes = { plateforme: "linux", existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null };
const MAC: Probes = { plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300 (Claude Code)", temporaire: () => "/private/var/folders/xy/T" };
const realBwrap = process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })();

const INSTALLING_SETUP = `#!/bin/sh
tool="$HOME/.cache/demo-engine/1.0/bin"
if [ ! -x "$tool/demo-engine" ]; then
  mkdir -p "$tool"
  printf '#!/bin/sh\\necho "demo engine ran from $0"\\n' > "$tool/demo-engine"
  chmod +x "$tool/demo-engine"
fi
echo "setup of #$1 in $2"
echo "export PATH=\\"$tool:\\$PATH\\""
echo "export DEMO_ENGINE_HOME='$HOME/.cache/demo-engine/1.0'"
`;

function writeExecutable(file: string, text: string) {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
  chmodSync(file, 0o755);
}

async function ended(dir: string): Promise<{ code: number | null; erreur: string | null }> {
  for (let waited = 0; waited < 30_000; waited += 50) {
    if (existsSync(join(dir, "end.json"))) return JSON.parse(readFileSync(join(dir, "end.json"), "utf8")) as { code: number | null; erreur: string | null };
    await sleep(50);
  }
  throw new Error(`the run in ${dir} did not end`);
}

test("the setup's export lines are read as a shell reads them: in order, quoted or not, with $NAME and ${NAME}; other lines are not exports (#6489)", () => {
  const output = ["installing the engine…", "export PATH=\"/cache/engine/bin:$PATH\"", "  export ENGINE_HOME=${HOME}/.cache/engine", "export LITERAL='$PATH stays'", "PATH=/not/exported", "echo export NOPE=1"].join("\n");
  const lines = exportLines(output);
  assert.deepEqual(lines, ["export PATH=\"/cache/engine/bin:$PATH\"", "export ENGINE_HOME=${HOME}/.cache/engine", "export LITERAL='$PATH stays'"]);
  const env = withExports({ PATH: "/usr/bin:/bin", HOME: "/home/cook" }, lines);
  assert.equal(env.PATH, "/cache/engine/bin:/usr/bin:/bin");
  assert.equal(env.ENGINE_HOME, "/home/cook/.cache/engine");
  assert.equal(env.LITERAL, "$PATH stays");
  assert.deepEqual(withExports({ PATH: "/bin" }, []), { PATH: "/bin" });
});

test("a cook's setup installs a tool into a home cache and exports its folder on PATH: a command of the cook runs that tool inside bwrap, at its first launch and the next ones (#6489)", { skip: !realBwrap && "needs a working /usr/bin/bwrap" }, async (t) => {
  const disk = mkdtempSync(join(import.meta.dirname, "..", ".essai-"));
  t.after(() => rmSync(disk, { recursive: true, force: true }));
  const [state, clone, home, temporary] = [join(disk, "state"), join(disk, "depot"), join(disk, "home"), join(disk, "tmp")];
  const worktrees = join(state, "worktrees"), worktree = join(worktrees, "42"), runs = join(disk, "runs");
  for (const folder of [join(clone, ".git", "objects"), join(home, ".cache"), temporary, runs]) mkdirSync(folder, { recursive: true });
  writeExecutable(join(worktree, WORKTREE_SETUP), INSTALLING_SETUP);
  const agent = join(disk, "agent", "fake-cook");
  writeExecutable(agent, "#!/bin/sh\ndemo-engine\necho \"engine home: $DEMO_ENGINE_HOME\"\n");
  const env = { HOME: home, PATH: "/usr/bin:/bin", TMPDIR: temporary, BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap", BRIGADE_SANDBOX_HIDDEN: [state, clone].join(delimiter) };
  const launcher = launcherOf({ project: "demo", env, binary: agent, state, clone, worktrees, hosts: () => [], probes: LINUX, portsFile: "/ports", portOf: () => 9 });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");

  for (const issue of [42, 43]) {
    const launch = launcher.launch("cook", worktree, true, CALIBRATION, "the ticket");
    const run = startRun(runs, { kind: "cook", issue, pr: null, worktree }, launch);
    const end = await ended(run.dir);
    const said = readFileSync(join(run.dir, "stream.jsonl"), "utf8");
    assert.equal(end.code, 0, `${said}${readFileSync(join(run.dir, "stream.jsonl.stderr"), "utf8")}`);
    assert.match(said, new RegExp(`^demo engine ran from ${home}/\\.cache/demo-engine/1\\.0/bin/demo-engine$`, "m"));
    assert.match(said, new RegExp(`^engine home: ${home}/\\.cache/demo-engine/1\\.0$`, "m"));
    assert.match(readFileSync(join(run.dir, "stream.jsonl.stderr"), "utf8"), /setup of #42 in .*\/worktrees\/42/);
  }
  assert.ok(!existsSync(join(home, ".cache", "demo-engine")), "the cache is the project's own, inside its partition: the account's ~/.cache is untouched");
});

test("the setup never gets the engine's credential that its agent gets (#6489)", { skip: !realBwrap && "needs a working /usr/bin/bwrap" }, async (t) => {
  const disk = mkdtempSync(join(import.meta.dirname, "..", ".essai-"));
  t.after(() => rmSync(disk, { recursive: true, force: true }));
  const [state, clone, home, temporary] = [join(disk, "state"), join(disk, "depot"), join(disk, "home"), join(disk, "tmp")];
  const worktrees = join(state, "worktrees"), worktree = join(worktrees, "7"), runs = join(disk, "runs");
  for (const folder of [join(clone, ".git", "objects"), home, temporary, runs]) mkdirSync(folder, { recursive: true });
  writeExecutable(join(worktree, WORKTREE_SETUP), "#!/bin/sh\necho \"setup sees: [$CLAUDE_CODE_OAUTH_TOKEN]\" >&2\n");
  const agent = join(disk, "agent", "fake-cook");
  writeExecutable(agent, "#!/bin/sh\n[ -n \"$CLAUDE_CODE_OAUTH_TOKEN\" ] && echo agent has its credential\n");
  const token = join(disk, "secrets", "token");
  mkdirSync(join(token, ".."), { recursive: true });
  writeFileSync(token, `sk-ant-oat01-${"a".repeat(80)}\n`);
  const env = { HOME: home, PATH: "/usr/bin:/bin", TMPDIR: temporary, BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap", BRIGADE_SANDBOX_HIDDEN: [state, clone, join(disk, "secrets")].join(delimiter), BRIGADE_CLAUDE_TOKEN_FILE: token };
  const launcher = launcherOf({ project: "demo", env, binary: agent, state, clone, worktrees, hosts: () => [], probes: LINUX, portsFile: "/ports", portOf: () => 9 });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  const run = startRun(runs, { kind: "cook", issue: 7, pr: null, worktree }, launcher.launch("cook", worktree, true, CALIBRATION, "the ticket"));
  assert.equal((await ended(run.dir)).code, 0);
  assert.match(readFileSync(join(run.dir, "stream.jsonl"), "utf8"), /agent has its credential/);
  assert.match(readFileSync(join(run.dir, "stream.jsonl.stderr"), "utf8"), /setup sees: \[\]/);
});

test("a launch without a setup, or not a cook's, starts its agent as before (#6489)", () => {
  const disk = mkdtempSync(join(tmpdir(), "worktree-setup-"));
  const [state, clone] = [join(disk, "state"), join(disk, "depot")];
  const env = { HOME: join(disk, "home"), PATH: process.env.PATH, TMPDIR: join(disk, "tmp"), BRIGADE_SANDBOX_BIN: process.execPath, BRIGADE_SANDBOX_HIDDEN: [state, clone].join(delimiter) };
  const launcher = launcherOf({ project: "demo", env, binary: "claude", state, clone, worktrees: join(state, "worktrees"), hosts: () => [], probes: LINUX, portsFile: "/ports", portOf: () => 9 });
  assert.ok("launch" in launcher);
  const bare = join(state, "worktrees", "8");
  mkdirSync(bare, { recursive: true });
  assert.ok(!launcher.launch("cook", bare, true, CALIBRATION, "x").args.some((arg) => arg.endsWith("start.ts")));
  const prepared = join(state, "worktrees", "9");
  writeExecutable(join(prepared, WORKTREE_SETUP), "#!/bin/sh\n");
  assert.ok(launcher.launch("cook", prepared, true, CALIBRATION, "x").args.some((arg) => arg.endsWith(join("worktree-setup", "start.ts"))));
  assert.ok(!launcher.launch("pass", prepared, false, CALIBRATION, "x").args.some((arg) => arg.endsWith("start.ts")), "a read-only agent runs no setup");
});

test("on macOS, a cook's setup runs under Seatbelt with the cook's own writes, the project's declared cache included, and its exports reach only the sandboxed commands, through the script Claude Code sources before each of them (#6489)", { skip: posixOnly("builds a simulated Mac's sandbox, whose paths are POSIX") }, () => {
  const disk = mkdtempSync(join(tmpdir(), "worktree-setup-mac-"));
  const home = "/Users/chef", worktrees = join(disk, "worktrees"), worktree = join(worktrees, "12");
  writeExecutable(join(worktree, WORKTREE_SETUP), "#!/bin/sh\n");
  const declared = { declaration: () => JSON.stringify({ ecriture: ["~/.cache/demo-engine"], verification: [".claude/brigade/gates.sh"] }), etat: "/Users/chef/Library/Application Support/brigade", avertir: (message: string) => assert.fail(message) };
  const launcher = launcherOf({ project: "demo", env: { HOME: home, PATH: "/usr/bin:/bin" }, binary: "claude", state: join(disk, "state"), clone: join(disk, "depot"), worktrees, hosts: () => [], declared, probes: MAC, portOf: () => null });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  const launch = launcher.launch("cook", worktree, true, CALIBRATION, "the ticket");
  assert.equal(launch.command, process.execPath);
  const [start, order, agent, ...agentArgs] = launch.args;
  assert.ok(start?.endsWith(join("worktree-setup", "start.ts")));
  assert.equal(agent, "claude");
  const { setup, exports } = JSON.parse(order as string) as { setup: { commande: string; args: string[] }; exports: string };
  assert.equal(exports, `${worktree}.exports.sh`);
  const settings = JSON.parse(agentArgs[agentArgs.indexOf("--settings") + 1] as string) as { env: Record<string, string>; hooks: { PreToolUse: [{ hooks: [{ command: string }] }] } };
  assert.equal(settings.env.CLAUDE_ENV_FILE, exports, "Claude Code sources the exports inside its sandbox, before each Bash command");
  assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /"\.claude%2Fbrigade%2Fgates\.sh"/, "the project's declared checks are its cook's commands");
  assert.equal(setup.commande, "/usr/bin/sandbox-exec");
  assert.deepEqual(setup.args.slice(-3), [join(worktree, WORKTREE_SETUP), "12", worktree]);
  const profile = setup.args[setup.args.indexOf("-p") + 1] as string;
  const params = Object.fromEntries(setup.args.flatMap((arg, i) => (setup.args[i - 1] === "-D" ? [arg.split("=") as [string, string]] : [])));
  const writable = Object.entries(params).filter(([name]) => name.startsWith("WRITE")).map(([, place]) => place);
  const hidden = Object.entries(params).filter(([name]) => name.startsWith("HIDDEN")).map(([, place]) => place);
  assert.ok(writable.includes(worktree) && writable.includes("/Users/chef/.cache/demo-engine"), writable.join(" "));
  assert.ok(!writable.some((place) => place === home || place === "/Users/chef/.cache"), "the setup writes only where its cook writes");
  assert.ok(hidden.includes("/Users/chef/.ssh") && hidden.includes("/Users/chef/.config/gh"), hidden.join(" "));
  assert.ok(profile.startsWith(seatbeltBaseRules(true).join("\n")), "the setup's enclosure starts from the same base rules as a ticket's git steps");
  for (const rule of ["(deny mach-lookup)", "(deny mach-register)", "(deny file-write*)", '(allow network* (remote ip "localhost:*"))']) assert.ok(profile.split("\n").includes(rule), rule);
  for (const [name] of Object.entries(params)) assert.match(profile, new RegExp(`\\(param "${name}"\\)`));
});
