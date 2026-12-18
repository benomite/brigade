// How the new kitchen launches its agents: on macOS inside Claude Code's
// sandbox, with the project's network allowlist; elsewhere inside bwrap — or
// not at all.
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { basename, delimiter, dirname, join, posix } from "node:path";
import { test } from "node:test";
import type { Sondes } from "../../src/bac-a-sable/detection.ts";
import type { Git } from "../../src/kitchen/kitchen.ts";
import { TOOLS_DECLARATION } from "../../src/shared/tools-declaration.ts";
import { LEGACY_NETWORK_FILE } from "../../src/shared/legacy-network-file.ts";
import { projectHosts } from "../../src/bac-a-sable/kitchen-sandbox.ts";
import { launcherOf } from "../../src/bac-a-sable/kitchen-launch.ts";
import { agentTemp, endAgentTemp, rootId, swapReport } from "../../src/bac-a-sable/agent-temp.ts";
import { readProjects, worktreesOf, type KitchenProject } from "../../src/shared/projects.ts";

// The simulated Mac's places are a Mac's: on Windows, the host's temporary
// directory is not a path the sandbox profile takes. Only Linux's bwrap test
// writes on the disk.
const root = "/Users/chef/Library/Application Support/brigade";
const home = "/Users/chef";
const worktrees = posix.join(root, "state", "worktrees");
const CALIBRATION = { model: "sonnet", effort: "low" };

// A Mac whose sandbox is there: Seatbelt, and a recent enough `claude`.
const mac = (overrides: Partial<Sondes> = {}): Sondes => ({ plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300 (Claude Code)", temporaire: () => "/private/var/folders/xy/T", ...overrides });

// The base branch declares one tool without a secret (its host opens), and one with a secret (its host stays shut to the agent).
const TOOLS = JSON.stringify({ tools: [{ name: "install", command: "setup.sh", hosts: ["registry.npmjs.org"] }, { name: "publish", command: "publish.sh", hosts: ["upload.example.com"], secret: "PUBLISH_TOKEN" }] });
const git: Git = async (_cwd, args) => {
  if (args.join(" ") === `show origin/main:${TOOLS_DECLARATION}`) return TOOLS;
  throw new Error(`fake git: ${args.join(" ")}`);
};

function place(probes: Sondes, hosts: Awaited<ReturnType<typeof projectHosts>> = []) {
  return { project: "demo", env: { HOME: home, PATH: process.env.PATH }, binary: "claude", state: posix.join(root, "state"), clone: posix.join(root, "depot"), worktrees, hosts: () => hosts, probes, portOf: () => null };
}

const settingsOf = (args: string[]) => JSON.parse(args[args.indexOf("--settings") + 1] as string) as { sandbox: { filesystem: { allowWrite: string[] }; network: { allowedDomains: string[] } }; hooks: { PermissionRequest: unknown } };

test("on darwin, a cook's launch goes through Claude Code's sandbox with the project's hosts, and writes only in its worktree", async () => {
  const launcher = launcherOf(place(mac(), await projectHosts(git, posix.join(root, "depot"), "main")));
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  const wt = posix.join(worktrees, "7-github");
  const launch = launcher.launch("cook", wt, true, CALIBRATION, "ticket");
  assert.equal(launch.command, "claude");
  assert.equal(launch.args[launch.args.indexOf("--permission-mode") + 1], "dontAsk");
  assert.ok(!launch.args.includes("bypassPermissions"));
  const { sandbox } = settingsOf(launch.args);
  assert.ok(sandbox.network.allowedDomains.includes("registry.npmjs.org"), sandbox.network.allowedDomains.join(" "));
  assert.ok(sandbox.network.allowedDomains.includes("github.com"));
  assert.ok(!sandbox.network.allowedDomains.includes("example.com"));
  assert.ok(!sandbox.network.allowedDomains.includes("upload.example.com"), "a tool with a secret opens nothing to the agent");
  assert.ok(sandbox.filesystem.allowWrite.includes(wt));
  assert.ok(sandbox.filesystem.allowWrite.every((lieu) => lieu === wt || !lieu.startsWith(root) || lieu.startsWith(home)), sandbox.filesystem.allowWrite.join(" "));
});

test("on darwin, a cook whose ticket authorizes .claude/brigade/ starts in default mode with the hook that opens it (#6057)", () => {
  const launcher = launcherOf(place(mac()));
  assert.ok("launch" in launcher);
  const launch = launcher.launch("cook", posix.join(worktrees, "7-github"), true, CALIBRATION, "ticket", true);
  assert.equal(launch.args[launch.args.indexOf("--permission-mode") + 1], "default");
  assert.match(JSON.stringify(settingsOf(launch.args).hooks.PermissionRequest), /crochet-brigade/);
});

test("on darwin, a read-only launch (reviewer, manager) writes nowhere", () => {
  const launcher = launcherOf(place(mac()));
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  for (const kind of ["pass", "manager"] as const) {
    const launch = launcher.launch(kind, posix.join(root, "depot"), false, CALIBRATION, "input");
    assert.deepEqual(settingsOf(launch.args).sandbox.filesystem.allowWrite, []);
  }
});

test("on darwin with the sandbox missing, no agent is launched and the one-line reason says why", () => {
  const launcher = launcherOf(place(mac({ existe: () => false })));
  assert.ok(!("launch" in launcher));
  assert.ok("refused" in launcher);
  assert.match(launcher.refused, /^no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not usable — Seatbelt est introuvable/);
  assert.ok(!launcher.refused.includes("\n"));
  const tooOld = launcherOf(place(mac({ versionDeClaude: () => "2.0.1" })));
  assert.ok("refused" in tooOld && tooOld.refused.includes("trop ancien"));
});

test("on Linux, the launch goes through bwrap unchanged, without Claude Code's sandbox", () => {
  const linux: Sondes = { plateforme: "linux", existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null };
  const bwrap = process.execPath;
  const disk = mkdtempSync(join(tmpdir(), "kitchen-launch-"));
  const [state, clone] = [join(disk, "state"), join(disk, "depot")];
  const launcher = launcherOf({ ...place(linux), portsFile: "/ports", portOf: () => 4000, env: { HOME: join(disk, "home"), PATH: process.env.PATH, TMPDIR: join(disk, "tmp"), BRIGADE_SANDBOX_BIN: bwrap, BRIGADE_SANDBOX_HIDDEN: [state, clone].join(delimiter) }, state, clone, worktrees: join(state, "worktrees") });
  assert.ok("launch" in launcher);
  const launch = launcher.launch("cook", join(state, "worktrees", "7-github"), true, CALIBRATION, "ticket");
  assert.ok(launch.args.includes(bwrap) && launch.args.includes("--unshare-pid"), launch.args.join(" "));
  assert.ok(launch.args.includes("claude"));
  assert.equal(launch.args[launch.args.indexOf("--permission-mode") + 1], "bypassPermissions");
  assert.ok(!launch.args.includes("--settings"));
});

test("on Linux with BRIGADE_STATION_PORTES not set, no agent is launched and the reason names the variable; with it set, the gate is still required", () => {
  const linux: Sondes = { plateforme: "linux", existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null };
  const disk = mkdtempSync(join(tmpdir(), "kitchen-launch-"));
  const [state, clone] = [join(disk, "state"), join(disk, "depot")];
  const env = { HOME: join(disk, "home"), PATH: process.env.PATH, TMPDIR: join(disk, "tmp"), BRIGADE_SANDBOX_BIN: process.execPath, BRIGADE_SANDBOX_HIDDEN: [state, clone].join(delimiter) };
  const base = { ...place(linux), env, state, clone, worktrees: join(state, "worktrees") };
  const without = launcherOf(base);
  assert.ok("refused" in without);
  assert.equal(without.refused, "no agent launched: on linux no agent leaves without its project's network gate, and BRIGADE_STATION_PORTES is not set (a test that spawns the kitchen sets it to a missing file)");
  const shut = launcherOf({ ...base, portsFile: "/ports" });
  assert.ok("launch" in shut);
  assert.throws(() => shut.launch("cook", join(state, "worktrees", "7-github"), true, CALIBRATION, "ticket"), /no network gate is open for demo/);
});

test("on darwin, no gates file is needed: nothing changes", () => {
  assert.ok("launch" in launcherOf({ ...place(mac()), portsFile: undefined }));
});

test("in bwrap, each agent gets a Claude Code root of its own, made empty, short enough, and gone with its worktree's agents (#5156)", () => {
  const linux: Sondes = { plateforme: "linux", existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null };
  const disk = mkdtempSync(join(tmpdir(), "kitchen-launch-"));
  const [state, clone, temporary] = [join(disk, "state"), join(disk, "depot"), join(disk, "tmp")];
  const env = { HOME: join(disk, "home"), PATH: process.env.PATH, TMPDIR: temporary, BRIGADE_SANDBOX_BIN: process.execPath, BRIGADE_SANDBOX_HIDDEN: [state, clone].join(delimiter) };
  const launcher = launcherOf({ ...place(linux), portsFile: "/ports", portOf: () => 4000, env, state, clone, worktrees: join(state, "worktrees") });
  assert.ok("launch" in launcher);
  const [seven, eight] = [join(state, "worktrees", "7-github"), join(state, "worktrees", "8-github")];
  const rootOf = (kind: "cook" | "pass" | "manager", cwd: string) => launcher.launch(kind, cwd, kind === "cook", CALIBRATION, "input").env.CLAUDE_CODE_TMPDIR as string;
  const cook = rootOf("cook", seven);
  assert.equal(dirname(cook), join(temporary, "brigade-cc"));
  if (process.platform !== "win32") assert.equal((statSync(cook).mode & 0o777).toString(8), "700");
  // Claude Code keeps its root under 44 bytes: on a station's /tmp, this one fits.
  assert.ok(Buffer.byteLength(join("/tmp", "brigade-cc", basename(cook), `claude-${process.getuid?.() ?? 1001}`)) <= 44);
  const roots = [cook, rootOf("pass", seven), rootOf("cook", eight), rootOf("manager", clone)];
  assert.equal(new Set(roots).size, 4, roots.join(" "));
  // What the previous agent of the same place left is gone: each launch starts empty.
  writeFileSync(join(cook, "left"), "");
  const again = rootOf("cook", seven);
  assert.notEqual(again, cook, "a launch never reuses the root of the previous one (#5545)");
  assert.ok(!existsSync(cook), "the previous launch's root goes at the next launch");
  assert.deepEqual(readdirSync(again), []);
  assert.ok(Buffer.byteLength(join("/tmp", "brigade-cc", basename(again), `claude-${process.getuid?.() ?? 1001}`)) <= 44);
  roots[0] = again;
  // The cook ended: only its own root goes. The pass started on its worktree keeps its root, still in use (#5408).
  launcher.ended("cook", seven);
  assert.deepEqual([existsSync(roots[0] as string), existsSync(roots[1] as string), existsSync(roots[2] as string)], [false, true, true]);
  launcher.ended("pass", seven);
  assert.equal(existsSync(roots[1] as string), false);
});

// A station in bwrap whose common folder can be swapped, and the folder a link in its place would lead to.
function swapped() {
  const linux: Sondes = { plateforme: "linux", existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null };
  const disk = mkdtempSync(join(tmpdir(), "kitchen-launch-"));
  const [state, clone, temporary, elsewhere] = [join(disk, "state"), join(disk, "depot"), join(disk, "tmp"), join(disk, "elsewhere")];
  const env = { HOME: join(disk, "home"), PATH: process.env.PATH, TMPDIR: temporary, BRIGADE_SANDBOX_BIN: process.execPath, BRIGADE_SANDBOX_HIDDEN: [state, clone].join(delimiter) };
  const lines: string[] = [];
  const launcher = launcherOf({ ...place(linux), portsFile: "/ports", portOf: () => 4000, env, state, clone, worktrees: join(state, "worktrees"), log: (line) => lines.push(line) });
  assert.ok("launch" in launcher);
  const seven = join(state, "worktrees", "7-github");
  const rootOf = (kind: "cook" | "supervisor" | "manager" = "cook", cwd: string = seven) => launcher.launch(kind, cwd, kind === "cook", CALIBRATION, "input").env.CLAUDE_CODE_TMPDIR as string;
  const own = rootOf();
  // A folder of the same name elsewhere, and a link to it in place of the common folder.
  mkdirSync(join(elsewhere, basename(own)), { recursive: true });
  writeFileSync(join(elsewhere, basename(own), "kept"), "");
  rmSync(dirname(own), { recursive: true });
  symlinkSync(elsewhere, dirname(own));
  return { launcher, lines, seven, clone, own, rootOf, kept: join(elsewhere, basename(own), "kept") };
}

test("at the end of a run, nothing is removed through a link in place of the common folder, and the log says why (#5156)", { skip: process.platform === "win32" }, () => {
  const { launcher, lines, seven, own, kept } = swapped();
  launcher.ended("cook", seven);
  assert.ok(existsSync(kept), "the folder of the same name elsewhere is kept");
  assert.ok(lstatSync(dirname(own)).isSymbolicLink());
  const kept2 = lines.filter((line) => !line.includes("Claude Code root "));
  assert.equal(kept2.length, 1, lines.join("\n"));
  assert.match(kept2[0] as string, /^the Claude Code roots of .*7-github are kept: .*brigade-cc is a link$/);
});

test("a launch replaces a link or a file in place of the common folder, and keeps the folder of the same name it led to (#5156)", { skip: process.platform === "win32" }, () => {
  const { own, rootOf, kept } = swapped();
  const [next, nextOf] = [rootOf(), rootOf];
  assert.ok(dirname(next) === dirname(own) && statSync(next).isDirectory());
  assert.ok(lstatSync(dirname(own)).isDirectory() && !lstatSync(dirname(own)).isSymbolicLink());
  assert.ok(existsSync(kept), "the folder of the same name elsewhere is kept");
  rmSync(dirname(own), { recursive: true });
  writeFileSync(dirname(own), "");
  assert.ok(statSync(nextOf()).isDirectory());
});

test("a launch on a worktree whose root holds a stale or linked tasks folder hands Claude Code a real, empty root (#5408)", { skip: process.platform === "win32" }, () => {
  const { own, rootOf, lines } = swapped();
  const uid = process.getuid?.() ?? 1001;
  // The common folder is sound again, but this worktree's root is a link to a folder holding a stale tasks tree.
  const stale = join(dirname(own), "..", "stale-tasks");
  rmSync(dirname(own), { force: true });
  mkdirSync(join(stale, `claude-${uid}`, "slug", "session", "tasks"), { recursive: true });
  mkdirSync(dirname(own));
  symlinkSync(stale, own);
  let root = rootOf();
  assert.ok(lstatSync(root).isDirectory() && !lstatSync(root).isSymbolicLink());
  assert.deepEqual(readdirSync(root), []);
  assert.ok(!existsSync(own), "the stale link of the previous root is gone");
  assert.ok(existsSync(join(stale, `claude-${uid}`, "slug", "session", "tasks")), "what the link led to is kept");
  // A real root of the same place that holds a link in place of Claude Code's `claude-<uid>` folder: made empty too.
  symlinkSync(stale, join(root, `claude-${uid}`));
  root = rootOf();
  assert.deepEqual(readdirSync(root), []);
  assert.ok(existsSync(join(stale, `claude-${uid}`)), "what the link led to is kept");
  assert.deepEqual(lines.filter((line) => !line.includes("Claude Code root")), []);
});

test("the supervisor and the manager, launched from the clone, each get a real, empty root of their own, even over a stale or linked one (#5425)", { skip: process.platform === "win32" }, () => {
  const { clone, rootOf, lines } = swapped();
  const uid = process.getuid?.() ?? 1001;
  const supervisor = (kind: "supervisor" | "manager") => rootOf(kind, clone);
  const first = supervisor("supervisor");
  assert.notEqual(first, supervisor("manager"), "the supervisor never shares the manager's root");
  // The supervisor's root left stale by the previous pass: a link to a tasks tree, and then a link inside it.
  const stale = join(dirname(first), "..", "stale-tasks");
  mkdirSync(join(stale, `claude-${uid}`, "slug", "session", "tasks"), { recursive: true });
  rmSync(first, { recursive: true });
  symlinkSync(stale, first);
  let current = supervisor("supervisor");
  assert.ok(lstatSync(current).isDirectory() && !lstatSync(current).isSymbolicLink());
  assert.deepEqual(readdirSync(current), []);
  symlinkSync(stale, join(current, `claude-${uid}`));
  current = supervisor("supervisor");
  assert.deepEqual(readdirSync(current), []);
  assert.ok(existsSync(join(stale, `claude-${uid}`, "slug", "session", "tasks")), "what the links led to is kept");
  // Claude Code wants its root under 44 bytes.
  assert.ok(Buffer.byteLength(join("/tmp", "brigade-cc", basename(current), `claude-${uid}`)) <= 44);
  assert.deepEqual(lines.filter((line) => !line.includes("Claude Code root")), []);
});

test("on darwin, the launch keeps Claude Code's own temporary root (#5156)", () => {
  const launcher = launcherOf(place(mac()));
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  assert.equal(launcher.launch("cook", posix.join(worktrees, "7-github"), true, CALIBRATION, "ticket").env.CLAUDE_CODE_TMPDIR, undefined);
});

test("off macOS without bwrap — Windows, a Linux desktop —, no agent is launched and the one-line reason says why", () => {
  for (const plateforme of ["win32", "linux"] as const) {
    const launcher = launcherOf(place({ plateforme, existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null }));
    assert.ok("refused" in launcher, plateforme);
    assert.equal(launcher.refused, `no agent launched: on ${plateforme} every agent runs inside the bwrap partition, and BRIGADE_SANDBOX_BIN is not set`);
  }
});

test("a project with only the old network file keeps exactly its hosts; both files are read together", async () => {
  const only = (files: Record<string, string>): Git => async (_cwd, args) => files[args[1]!.replace("origin/main:", "")] ?? Promise.reject(new Error("no such path"));
  const hosts = (list: Awaited<ReturnType<typeof projectHosts>>) => list.filter((regle) => regle.origine === "project").map((regle) => regle.hote);
  assert.deepEqual(hosts(await projectHosts(only({ [LEGACY_NETWORK_FILE]: "# old\nregistry.npmjs.org\n*.example.org:8080\n" }), "/x", "main")), ["registry.npmjs.org", "example.org"]);
  assert.deepEqual(hosts(await projectHosts(only({ [LEGACY_NETWORK_FILE]: "old.example.com\n", [TOOLS_DECLARATION]: TOOLS }), "/x", "main")), ["registry.npmjs.org", "old.example.com"]);
});

test("the project's hosts are the base ones when the base branch declares none", async () => {
  const hosts = await projectHosts(async () => Promise.reject(new Error("no such path")), posix.join(root, "depot"), "main");
  assert.ok(hosts.some((regle) => regle.hote === "github.com"));
  assert.ok(!hosts.some((regle) => regle.hote === "registry.npmjs.org"));
});

test("worktrees sit beside the project's clone, outside the station dir, and the Mac sandbox accepts them (#4783)", () => {
  const station = `${home}/.config/brigade/station`;
  const [project] = readProjects("secondes benomite/secondes main CLONE=/Users/chef/Brigade/secondes\n", station);
  assert.equal(worktreesOf(project as KitchenProject), join("/Users/chef/Brigade", ".brigade-worktrees", "secondes"));
  const wts = "/Users/chef/Brigade/.brigade-worktrees/secondes"; // the simulated Mac gets POSIX paths, whatever the host
  assert.ok(!wts.startsWith(station));
  const forbidden = mac({ existe: () => true });
  const launcher = launcherOf({ ...place(forbidden), state: `${station}/kitchen/secondes`, clone: (project as KitchenProject).clone, worktrees: wts });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  const wt = posix.join(wts, "7-github");
  assert.ok(settingsOf(launcher.launch("cook", wt, true, CALIBRATION, "ticket").args).sandbox.filesystem.allowWrite.includes(wt));
  const before = launcherOf({ ...place(forbidden), worktrees: `${station}/kitchen/secondes/worktrees` });
  assert.ok("refused" in before, "the old layout must stay refused");
});

test("two kitchens launching the supervisor on the same clone never empty each other's root; a dead kitchen's is cleared (#5425)", { skip: process.platform === "win32" }, () => {
  const { clone, rootOf } = swapped();
  const mine = rootOf("supervisor", clone);
  const prefix = basename(mine).slice(0, 8);
  // Another kitchen, alive (this test's parent process), is running its supervisor on the same clone: its root has a file.
  const other = join(dirname(mine), `${prefix}${process.ppid.toString(36)}`);
  mkdirSync(other);
  writeFileSync(join(other, "tasks-in-use"), "");
  // A kitchen that is gone (a pid no process holds) left its own.
  const gone = join(dirname(mine), `${prefix}${(2 ** 22 + 5).toString(36)}`);
  mkdirSync(gone);
  assert.ok(basename(rootOf("supervisor", clone)).startsWith(`${prefix}${process.pid.toString(36)}.`));
  assert.ok(existsSync(join(other, "tasks-in-use")), "the living kitchen's root is untouched");
  assert.ok(!existsSync(gone), "the dead kitchen's root is cleared");
  assert.notEqual(other, mine);
});

test("another kitchen, a real process, launching its supervisor on the same clone and TMPDIR leaves this kitchen's root alone (#5425)", { skip: process.platform === "win32" }, () => {
  const { clone, rootOf } = swapped();
  const mine = rootOf("supervisor", clone);
  writeFileSync(join(mine, "tasks-in-use"), "");
  const module = pathToFileURL(join(import.meta.dirname, "../../src/bac-a-sable/agent-temp.ts")).href;
  const script = `import { agentTemp } from ${JSON.stringify(module)}; process.stdout.write(agentTemp(process.argv[1], "supervisor", process.argv[2]) + "\\n" + process.pid.toString(36));`;
  const ran = spawnSync(process.execPath, ["--input-type=module", "-e", script, dirname(dirname(mine)), clone], { encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  const [theirs, pid] = ran.stdout.split("\n") as [string, string];
  assert.ok(basename(mine).includes(`${process.pid.toString(36)}.`), mine);
  assert.ok(basename(theirs).includes(`${pid}.`), theirs);
  assert.notEqual(theirs, mine);
  assert.ok(existsSync(join(mine, "tasks-in-use")), "this kitchen's root keeps its file");
});

test("a launch logs the identity of the root it made, and a refusal in an agent's stream is reported with the state of each folder of its path (#5455)", { skip: process.platform === "win32" }, () => {
  const { clone, rootOf, own, lines, kept } = swapped();
  const root = rootOf("supervisor", clone);
  assert.ok(lines.some((line) => line.includes(`Claude Code root ${root} is dev:ino ${rootId(root)}`)), lines.join("\n"));
  const stream = join(dirname(root), "stream.jsonl");
  const refused = (path: string) => JSON.stringify({ type: "user", text: `task output swap refused (tasks dir moved or linked): ${path}. To recover: restart` });
  const tasks = join(root, "claude-1001", "slug", "session", "tasks", "b1.output");
  writeFileSync(stream, "{}\n");
  assert.equal(swapReport(stream), null, "no refusal, nothing to report");
  // The root as made, then a link in place of its Claude Code folder, as a moved folder would look.
  mkdirSync(join(root, "elsewhere"));
  symlinkSync(join(root, "elsewhere"), join(root, "claude-1001"));
  writeFileSync(stream, `${refused(tasks)}\n`);
  const report = swapReport(stream) as string;
  assert.match(report, /refused a task output \(tasks dir moved or linked\)/);
  assert.match(report, new RegExp(`${join(root, "claude-1001").replaceAll("/", "\\/")}: link uid \\d+ dev:ino \\d+:\\d+ changed \\S+ real ${realpathSync(join(root, "elsewhere")).replaceAll("/", "\\/")}`));
  assert.match(report, new RegExp(`${join(root, "claude-1001", "slug").replaceAll("/", "\\/")}: absent`));
  assert.match(report, /mounts covering it: /);
  assert.ok(own.length > 0 && existsSync(kept));
});

test("the report of a refusal never throws, whatever the refused path goes through (#5455)", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "swap-"));
  try {
    const file = join(dir, "file");
    writeFileSync(file, "x");
    const stream = join(dir, "stream.jsonl");
    for (const path of [join(file, "x", "y"), "/root/x/y/z.output"]) {
      writeFileSync(stream, `task output swap refused (tasks dir moved or linked): ${path}\n`);
      assert.equal(typeof swapReport(stream), "string", path);
    }
    mkdirSync(join(dir, "dir.jsonl"));
    assert.equal(swapReport(join(dir, "dir.jsonl")), null, "an unreadable stream reports nothing");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an agent's Claude Code root is a real path even when the temporary folder is, or sits under, a link: Claude Code refuses its first command through one (#5455)", { skip: process.platform === "win32" }, () => {
  const disk = realpathSync(mkdtempSync(join(tmpdir(), "kitchen-link-")));
  mkdirSync(join(disk, "real"));
  symlinkSync(join(disk, "real"), join(disk, "link"));
  const place = agentTemp(join(disk, "link"), "cook", "/work/7-github");
  assert.equal(realpathSync(place), place, `${place} runs through a link`);
  assert.ok(place.startsWith(join(disk, "real")));
  assert.equal(endAgentTemp(join(disk, "link"), "cook", "/work/7-github"), null);
  assert.equal(existsSync(place), false, "the root of the ended agent goes, through the same real path");
});

test("GITLAB_TOKEN in the station's environment is one of the kitchen's secrets and never reaches an agent", async () => {
  const { secretsOf } = await import("../../src/kitchen/secrets.ts");
  const env = { HOME: home, PATH: process.env.PATH, GH_TOKEN: "gh-secret", GITHUB_TOKEN: "github-secret", GITLAB_TOKEN: "gitlab-secret" };
  assert.equal(secretsOf(env).GITLAB_TOKEN, "gitlab-secret");
  const launcher = launcherOf({ ...place(mac()), env });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  for (const kind of ["cook", "pass", "manager"] as const) {
    const launch = launcher.launch(kind, posix.join(worktrees, "7-github"), kind === "cook", CALIBRATION, "ticket");
    for (const name of ["GH_TOKEN", "GITHUB_TOKEN", "GITLAB_TOKEN"]) assert.equal(launch.env[name], undefined, `${kind} got ${name}`);
    assert.ok(!JSON.stringify(launch).includes("gitlab-secret"));
  }
});
