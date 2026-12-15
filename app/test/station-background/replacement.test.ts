// L'app mise à jour remplace l'hôte qui tourne sur du vieux code (#4883) : de vrais process (hôtes, cuisines, relais), un faux
// paquet d'app, et un faux launchd qui lance, arrête et décrit l'agent `brigade.station` comme le vrai.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { jusqua, repertoireTemporaire } from "../../../runtime/test/outils.ts";
import { holdingOfTheStation } from "../../src/workstation/station.ts";
import { HOST, launchTheBackground, readStateOfBackground } from "../../src/station-background/background.ts";
import { holdTheStationOfBackground } from "../../src/station-background/attached.ts";
import { LABEL, type System } from "../../src/station-background/registration.ts";
import { FAILURE, LOCK, adoptTheUnmanagedHost, holderOf, judgeTheHost, lineOfTheOlderKitchen, readTheFailure, lookAtTheProcess, openTheStation, replaceTheOldHost, underTheLock } from "../../src/station-background/replacement.ts";
import { CACHE_OF_COMPILATION } from "../helpers/cache-of-compilation.ts";

const LINUX: string | false = process.platform === "linux" ? false : "reads /proc";
const BRAND = "Written by the brigade app (app/src/station-background/registration.ts)";

const alive = (pid: number | undefined) => {
  if (pid === undefined) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// La cuisine d'essai : elle se dit en service à la version de son runtime, tient un agent sous son relais — un process à
// part, qui survit à la cuisine —, et collecte son résultat quand il paraît.
const KITCHEN = `import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.env.BRIGADE_STATION_DIR;
const version = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8")).version;
writeFileSync(join(root, "en-service"), JSON.stringify({ version, pid: process.pid, depuis: new Date().toISOString(), servis: [], refuses: {} }));
const relay = join(root, "relay.pid");
const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
if (!existsSync(relay) || !running(Number(readFileSync(relay, "utf8")))) {
  const child = spawn(process.execPath, ["-e", "const fs=require('fs');setInterval(()=>{if(fs.existsSync(process.argv[1]+'/go')){fs.writeFileSync(process.argv[1]+'/agent-result','done');process.exit(0)}},100)", root], { detached: true, stdio: "ignore" });
  child.unref();
  writeFileSync(relay, String(child.pid));
}
setInterval(() => {
  if (existsSync(join(root, "agent-result")) && !existsSync(join(root, "collected"))) writeFileSync(join(root, "collected"), version);
}, 100);
process.on("SIGTERM", () => process.exit(0));
`;

// Un hôte qui ne contient pas le code de #4883 : il tient la marque et la cuisine, et n'écrit aucune version dans `fond.json`.
const OLD_HOST = `import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [, , root, embedded] = process.argv;
try { writeFileSync(join(root, "app.pid"), process.pid + "\\n", { flag: "wx" }); } catch { process.exit(0); }
const kitchen = spawn(process.execPath, [embedded], { stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, BRIGADE_STATION_DIR: root } });
writeFileSync(join(root, "fond.json"), JSON.stringify({ pid: process.pid, etat: "demarree", redemarrage: null, motif: null }));
setInterval(() => { const now = new Date(); try { writeFileSync(join(root, "app.pid"), process.pid + "\\n"); } catch {} }, 500);
process.on("SIGTERM", () => { kitchen.kill(); rmSync(join(root, "app.pid"), { force: true }); process.exit(0); });
`;

type Launched = { pid: number | undefined; plist: string; exit?: number | null };

// Le faux launchd : `bootstrap` lance ce que dit le plist, `bootout` arrête le seul process de l'agent (comme
// `AbandonProcessGroup`), `print` dit son pid. Chaque appel est noté.
// `removalMs` : le temps que launchd met à retirer un service après `bootout` (il y reste visible, sans process) ;
// `refusals.left` : le nombre de `bootstrap` qu'il refuse d'abord, code 5, une fois `refusals.afterBootouts` `bootout` faits (#4971).
function fakeLaunchd(t: TestContext, machine: string, cwd: string) {
  const agents = new Map<string, Launched>();
  const slow = { removalMs: 0, removedAt: undefined as number | undefined, refusals: { left: 0, afterBootouts: 0 }, bootouts: 0 };
  const calls: string[] = [];
  // Le `launchctl` que les process lancés ici trouvent dans leur PATH (l'hôte l'appelle lui-même) : il passe ses arguments au faux
  // launchd par un socket, et rend sa réponse.
  const bin = join(machine, "bin");
  const socket = join(machine, "launchd.sock");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "launchctl"), `#!${process.execPath}\nconst { connect } = require("node:net");\nconst c = connect(${JSON.stringify(socket)});\nlet out = "";\nc.on("data", (d) => { out += d; });\nc.on("end", () => { const r = JSON.parse(out); process.stdout.write(r.sortie); process.exit(r.code); });\nc.on("error", () => process.exit(111));\nc.end(JSON.stringify(process.argv.slice(2)));\n`);
  chmodSync(join(bin, "launchctl"), 0o755);
  const server = createServer({ allowHalfOpen: true }, (connection) => {
    let said = "";
    connection.on("data", (d) => { said += d; });
    connection.on("end", () => void executer("launchctl", JSON.parse(said) as string[]).then((r) => connection.end(JSON.stringify(r))));
  }).listen(socket);
  t.after(() => void server.close());
  // `refuse` : launchd refuse de charger l'agent (« Bootstrap failed: 5: Input/output error », 30 novembre).
  // `exits` : le code de sortie de chaque instance que launchd a lancée — 0 quand l'hôte a trouvé la station tenue (host.ts).
  const state = { refuse: false, exits: [] as (number | null)[] };
  const start = (plist: string) => {
    const array = /<array>([\s\S]*?)<\/array>/.exec(readFileSync(plist, "utf8"))?.[1] ?? "";
    const arguments_ = [...array.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => (m[1] ?? "").replaceAll("&amp;", "&"));
    const env = Object.fromEntries([...readFileSync(plist, "utf8").matchAll(/<key>([A-Z_]+)<\/key>\s*<string>([^<]*)<\/string>/g)].map((m) => [m[1] ?? "", m[2] ?? ""]));
    const log = openSync(join(machine, "launchd.log"), "a");
    const child = spawn(arguments_[0] ?? "", arguments_.slice(1), { detached: true, stdio: ["ignore", log, log], cwd, env: { ...process.env, ...CACHE_OF_COMPILATION, ...env, PATH: `${bin}:${process.env.PATH}` } });
    child.on("error", () => {});
    child.once("exit", (code) => state.exits.push(code));
    child.unref();
    return child.pid;
  };
  const executer: System["executer"] = async (command, args) => {
    calls.push([command, ...args].join(" "));
    const [verb = "", target = "", plist = ""] = args;
    assert.equal(command, "launchctl");
    if (slow.removedAt !== undefined && Date.now() >= slow.removedAt) {
      agents.delete(LABEL);
      slow.removedAt = undefined;
    }
    const agent = agents.get(LABEL);
    if (verb === "print") return agent === undefined ? { code: 113, sortie: "not found" } : { code: 0, sortie: `${LABEL} = {\n\tstate = running\n${alive(agent.pid) ? `\tpid = ${agent.pid}\n` : ""}}` };
    if (verb === "bootout") {
      if (agent === undefined) return { code: 113, sortie: "not loaded" };
      slow.bootouts++;
      if (agent.pid !== undefined && alive(agent.pid)) {
        process.kill(agent.pid, "SIGTERM");
        await jusqua(() => !alive(agent.pid), 5_000);
      }
      if (slow.removalMs > 0) slow.removedAt = Date.now() + slow.removalMs;
      else agents.delete(LABEL);
      return { code: 0, sortie: "" };
    }
    if (verb === "bootstrap") {
      if (agent !== undefined) return { code: 5, sortie: "already loaded" };
      if (state.refuse || (slow.refusals.left > 0 && slow.bootouts >= slow.refusals.afterBootouts)) {
        slow.refusals.left--;
        return { code: 5, sortie: "Bootstrap failed: 5: Input/output error" };
      }
      agents.set(LABEL, { pid: start(plist), plist });
      return { code: 0, sortie: "" };
    }
    if (verb === "kickstart") {
      if (agent === undefined) return { code: 113, sortie: "not loaded" };
      if (target === "-k" && alive(agent.pid)) process.kill(agent.pid ?? 0, "SIGTERM");
      if (!alive(agent.pid)) agent.pid = start(agent.plist);
      return { code: 0, sortie: "" };
    }
    return { code: 1, sortie: `unknown ${verb}` };
  };
  t.after(() => {
    for (const agent of agents.values()) if (alive(agent.pid)) process.kill(agent.pid ?? 0, "SIGKILL");
  });
  return { executer, calls, agents, start, state, slow };
}

// Tous les process dont la ligne de commande contient `text`.
function processesOf(text: string): number[] {
  return readdirSync("/proc").filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid).filter((p) => {
    try {
      return readFileSync(`/proc/${p}/cmdline`, "utf8").replaceAll("\0", " ").includes(text);
    } catch {
      return false;
    }
  }).map(Number);
}

// Un ordinateur : un paquet d'app « installé » à la version `version` (le vrai hôte y est lié, la cuisine d'essai écrite), un
// répertoire de station, et le faux launchd.
// `blank` : un Mac où l'app n'a jamais tourné, sans répertoire de station.
function oneComputer(t: TestContext, { blank = false } = {}) {
  const machine = repertoireTemporaire(t);
  const root = join(machine, "station");
  const home = join(machine, "home");
  const where = join(machine, "cwd");
  if (!blank) mkdirSync(root, { recursive: true });
  mkdirSync(where, { recursive: true });
  mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
  const launchd = fakeLaunchd(t, machine, where);
  const bundle = (name: string, version: string, host?: string, kitchen = KITCHEN) => {
    const app = join(machine, name);
    mkdirSync(join(app, "runtime", "src", "kitchen"), { recursive: true });
    mkdirSync(join(app, "app", "src", "station-background"), { recursive: true });
    writeFileSync(join(app, "runtime", "package.json"), JSON.stringify({ name: "brigade-runtime", version }));
    writeFileSync(join(app, "runtime", "src", "kitchen", "main.ts"), kitchen);
    const script = join(app, "app", "src", "station-background", "host.ts");
    if (host === undefined) symlinkSync(HOST, script);
    else writeFileSync(script, host);
    return { app, host: script, embedded: join(app, "runtime", "src", "kitchen", "main.ts"), version };
  };
  const system = (b: { host: string; embedded: string }): System => ({ plateforme: "darwin", maison: home, localAppData: undefined, uid: 501, executer: launchd.executer, node: process.execPath, hote: b.host, racine: root, embarque: b.embedded, chemin: process.env.PATH, binaire: "/Applications/Brigade.app" });
  // L'agent tel qu'une version d'avant le laissait, chargé et lancé.
  const runAsInstalled = async (b: { host: string; embedded: string }) => {
    const plist = join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
    const strings = [process.execPath, b.host, root, b.embedded].map((a) => `<string>${a}</string>`).join("");
    writeFileSync(plist, `<!-- ${BRAND} -->\n<array>${strings}</array><key>BRIGADE_STATION_DIR</key><string>${root}</string><key>HOME</key><string>${home}</string>\n`);
    await launchd.executer("launchctl", ["bootstrap", "gui/501", plist]);
    await jusqua(() => holdingOfTheStation(root) !== undefined && existsSync(join(root, "relay.pid")), 10_000);
    return holdingOfTheStation(root) ?? assert.fail("no host");
  };
  const open = (b: { host: string; embedded: string; version: string }, extra: { attenteMs?: number } = {}) => openTheStation({ system: system(b), version: b.version, dire: () => {}, ...extra });
  t.after(() => {
    for (const pid of processesOf(machine)) if (alive(pid)) process.kill(pid, "SIGKILL");
  });
  return { machine, root, home, launchd, bundle, system, runAsInstalled, open };
}

const parentOf = (pid: number): number | undefined => {
  try {
    return Number(readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /, "").split(" ")[1]);
  } catch {
    return undefined;
  }
};

const descendsFrom = (pid: number, ancestor: number) => {
  for (let up = parentOf(pid), hops = 0; up !== undefined && up > 1 && hops < 8; up = parentOf(up), hops += 1) if (up === ancestor) return true;
  return false;
};

const lookAtTheHost = (pid: number) => lookAtTheProcess(pid) ?? assert.fail(`process ${pid} is not there (${JSON.stringify(readFileSync(`/proc/${pid}/cmdline`, "utf8"))}, ${existsSync(`/proc/${pid}/cmdline`)}, ${existsSync(`/proc/${pid}`) && readFileSync(`/proc/${pid}/status`, "utf8").split("\n")[2]})`);

// `en-service` peut être lu pendant qu'il s'écrit : vide ou coupé, il ne se lit pas encore.
const readInService = (root: string): { pid?: number; version?: string } | undefined => {
  try { return JSON.parse(readFileSync(join(root, "en-service"), "utf8")); } catch { return undefined; }
};

// Après le remplacement : l'hôte et la cuisine tournent depuis l'app installée, à sa version, sur des chemins qui existent.
async function assertRunsFrom(c: ReturnType<typeof oneComputer>, b: { app: string; version: string }, old: number) {
  await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== old, 60_000);
  // Le nouvel hôte tient la station avant d'avoir écrit sa version et sa cuisine : on attend les deux.
  await jusqua(() => readStateOfBackground(c.root)?.version === b.version && readInService(c.root)?.version === b.version, 60_000);
  const host = holdingOfTheStation(c.root) ?? assert.fail("no host");
  assert.notEqual(host, old);
  assert.ok(!alive(old), "the old host is gone");
  const hostSeen = lookAtTheHost(host);
  assert.ok(hostSeen.script?.startsWith(b.app) && existsSync(hostSeen.script), `the host runs from the installed app (${hostSeen.script})`);
  assert.ok(typeof hostSeen.cwd === "string" && existsSync(hostSeen.cwd), "its working directory exists");
  assert.ok(existsSync(hostSeen.binary ?? "/nowhere"), "its binary exists");
  assert.equal(readStateOfBackground(c.root)?.version, b.version);
  const inService = JSON.parse(readFileSync(join(c.root, "en-service"), "utf8")) as { version: string; pid: number };
  assert.equal(inService.version, b.version);
  const kitchen = lookAtTheHost(inService.pid);
  assert.ok(kitchen.line.includes(b.app), "the kitchen runs from the installed app");
  assert.ok(typeof kitchen.cwd === "string" && existsSync(kitchen.cwd));
  return { host, kitchen: inService.pid };
}

test("a host without this code, run from a removed copy of the app and at 1.2.4, is replaced through launchd by the host and the kitchen of the installed 1.4.0, and the agent under its relay is collected", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsInstalled(old);
  const relay = Number(readFileSync(join(c.root, "relay.pid"), "utf8"));
  assert.ok(alive(relay));
  // La copie d'avant est retirée par la mise à jour de l'app ; l'hôte qui y tourne n'en sait rien.
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  const started = Date.now();
  const registration = await c.open(installed);
  assert.deepEqual(registration, { par: "launchd" });
  const { kitchen } = await assertRunsFrom(c, installed, oldPid);
  assert.ok(Date.now() - started < 60_000, "within a minute");
  assert.ok(c.launchd.calls.some((call) => call.startsWith("launchctl bootout")), "launchd stopped it");
  // L'agent sous son relais n'a pas été arrêté ; son résultat est collecté par la cuisine de 1.4.0.
  assert.ok(alive(relay), "the relay survives the replacement");
  assert.equal(Number(readFileSync(join(c.root, "relay.pid"), "utf8")), relay, "no second relay");
  writeFileSync(join(c.root, "go"), "");
  await jusqua(() => existsSync(join(c.root, "collected")), 10_000);
  assert.equal(readFileSync(join(c.root, "collected"), "utf8"), "1.4.0");
  assert.ok(alive(kitchen));
});

test("a host that carries this code but runs 1.2.4 in an app updated in place (same plist) is replaced too: launchd reloads the agent even when its plist is unchanged", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.2.4");
  assert.deepEqual(await c.open(app), { par: "launchd" });
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && existsSync(join(c.root, "relay.pid")), 10_000);
  const oldPid = holdingOfTheStation(c.root) ?? assert.fail("no host");
  writeFileSync(join(app.app, "runtime", "package.json"), JSON.stringify({ name: "brigade-runtime", version: "1.4.0" }));
  c.launchd.calls.length = 0;
  await c.open({ ...app, version: "1.4.0" });
  await assertRunsFrom(c, { app: app.app, version: "1.4.0" }, oldPid);
  assert.ok(c.launchd.calls.some((call) => call.startsWith("launchctl bootout")));
});

// Un hôte de 1.2.4 qui tourne, et la 1.4.0 installée qui doit le remplacer.
async function oldHostAndNewApp(c: ReturnType<typeof oneComputer>) {
  const old = c.bundle("Brigade.app.ancienne.2", "1.2.4");
  const oldPid = await c.runAsInstalled(old);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4", 10_000);
  rmSync(old.app, { recursive: true });
  return { oldPid, installed: c.bundle("Brigade.app", "1.4.0") };
}

test("launchd takes time to remove the agent after bootout: the replacement waits until it is gone, then bootstraps once (#4971)", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const { oldPid, installed } = await oldHostAndNewApp(c);
  c.launchd.slow.removalMs = 1_500;
  c.launchd.calls.length = 0;
  assert.deepEqual(await c.open(installed), { par: "launchd" });
  await assertRunsFrom(c, installed, oldPid);
  const bootstraps = c.launchd.calls.filter((call) => call.startsWith("launchctl bootstrap"));
  assert.equal(bootstraps.length, 1, c.launchd.calls.join("\n"));
  const afterBootout = c.launchd.calls.slice(c.launchd.calls.findIndex((call) => call.startsWith("launchctl bootout")));
  assert.ok(afterBootout.filter((call) => call.startsWith("launchctl print")).length >= 2, "it looked until the agent was gone");
  assert.equal(processesOf(join(installed.app, "app")).filter((pid) => alive(pid)).length > 0, true);
});

test("launchd refuses bootstrap with error 5 a few times: the replacement retries and one host runs (#4971)", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const { oldPid, installed } = await oldHostAndNewApp(c);
  c.launchd.slow.refusals.left = 3;
  c.launchd.calls.length = 0;
  assert.deepEqual(await c.open(installed), { par: "launchd" });
  await assertRunsFrom(c, installed, oldPid);
  assert.equal(c.launchd.calls.filter((call) => call.startsWith("launchctl bootstrap")).length, 4, c.launchd.calls.join("\n"));
  assert.equal(c.launchd.agents.size, 1);
});

test("launchd refuses bootstrap with error 5 for more than 30 seconds (fake clock): the replacement fails as before, remplacement.echec gives the last error, no host runs twice (#4971)", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const { installed } = await oldHostAndNewApp(c);
  c.launchd.slow.refusals.left = Number.POSITIVE_INFINITY;
  const clock = { at: 0 };
  const system = { ...c.system(installed), maintenant: () => clock.at, dormir: async (ms: number) => { clock.at += ms; } };
  const result = await openTheStation({ system, version: "1.4.0", dire: () => {}, attenteMs: 1_000 });
  assert.ok("refus" in result, JSON.stringify(result));
  assert.match(result.refus, /Bootstrap failed: 5: Input\/output error/);
  assert.ok(clock.at >= 30_000 && clock.at < 31_000, `retried for ${clock.at} ms`);
  const failure = readTheFailure(c.root);
  assert.equal(failure?.essais, 1);
  assert.match(failure?.pourquoi ?? "", /exit code 5/);
  assert.equal(c.launchd.agents.size, 0, "nothing loaded: no host");
  assert.equal(processesOf(join(installed.app, "app")).filter((pid) => alive(pid)).length, 0, "no new host");
});

test("a host at the app's own version whose copy of the app was removed (script and working directory gone) is replaced", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.2", "1.4.0");
  const oldPid = await c.runAsInstalled(old);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.4.0", 10_000);
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  await c.open(installed);
  await assertRunsFrom(c, installed, oldPid);
});

test("a host that is up to date is left running: same pid, nothing stopped", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  await c.open(app);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.4.0" && existsSync(join(c.root, "en-service")), 10_000);
  const pid = holdingOfTheStation(c.root);
  c.launchd.calls.length = 0;
  await c.open(app);
  assert.equal(holdingOfTheStation(c.root), pid);
  assert.ok(alive(pid));
  assert.ok(!c.launchd.calls.some((call) => /bootout|-k/.test(call)), c.launchd.calls.join("\n"));
});

test("a host whose version is unknown, older, or whose files are gone is judged stale; a process that is not this station's host is never stopped", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  const host = await c.runAsInstalled(app);
  writeFileSync(join(c.root, "fond.json"), JSON.stringify({ pid: host, etat: "demarree", redemarrage: null, motif: null }));
  const seen = lookAtTheHost(host);
  const judge = (over: Partial<Parameters<typeof judgeTheHost>[0]> = {}, vu = (_: number) => seen) => judgeTheHost({ racine: c.root, pid: host, launchdPid: host, version: "1.4.0", vu, ...over });
  // Cet hôte d'essai n'écrit pas de version : inconnue.
  assert.deepEqual(judge(), { quoi: "perime", motifs: ["its version is unknown"] });
  writeFileSync(join(c.root, "fond.json"), JSON.stringify({ pid: host, etat: "demarree", redemarrage: null, motif: null, version: "1.4.0" }));
  assert.deepEqual(judge(), { quoi: "recent" });
  assert.match(JSON.stringify(judge({ version: "1.5.0" })), /it is 1.4.0, the app is 1.5.0/);
  assert.match(JSON.stringify(judge({}, () => ({ ...seen, binary: "/nowhere/node" }))), /binary \/nowhere\/node no longer exists/);
  assert.match(JSON.stringify(judge({}, () => ({ ...seen, cwd: "/nowhere" }))), /working directory \/nowhere no longer exists/);
  assert.match(JSON.stringify(judge({}, () => ({ ...seen, script: "/nowhere/station-background/host.ts" }))), /script \/nowhere\/station-background\/host.ts no longer exists/);
  // Pas l'hôte de cette station : un autre script, un autre répertoire, ou un agent que launchd ne dit pas tenir.
  assert.equal(judge({}, () => ({ ...seen, script: undefined })).quoi, "ignore");
  assert.equal(judge({ racine: join(c.machine, "another-station") }).quoi, "ignore");
  assert.equal(judge({ launchdPid: host + 1 }).quoi, "ignore");
  assert.equal(judge({ launchdPid: undefined }).quoi, "ignore");
  assert.equal(judge({}, () => undefined as never).quoi, "ignore");
});

test("a process that holds the station but is not its host is never stopped, nor is anything launched", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  // Un process étranger tient la marque, et launchd dit tenir le même pid : sa ligne de commande n'est pas celle de l'hôte.
  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", c.root], { stdio: "ignore" });
  t.after(() => stranger.kill("SIGKILL"));
  await jusqua(() => lookAtTheProcess(stranger.pid ?? 0) !== undefined, 10_000);
  writeFileSync(join(c.root, "app.pid"), `${stranger.pid}\n`);
  const plist = join(c.home, "Library", "LaunchAgents", `${LABEL}.plist`);
  writeFileSync(plist, `<!-- ${BRAND} -->\n<array><string>${process.execPath}</string><string>-e</string><string>setInterval(() => {}, 1000)</string><string>${c.root}</string></array>\n`);
  await c.launchd.executer("launchctl", ["bootstrap", "gui/501", plist]);
  const heldBy = c.launchd.agents.get(LABEL)?.pid ?? assert.fail("not loaded");
  // Tout juste lancé, un process n'a pas encore sa ligne de commande (/proc la rend vide pendant l'exec) : il n'est alors « pas regardable », pas « pas l'hôte ».
  await jusqua(() => lookAtTheProcess(heldBy)?.line.includes(c.root) === true, 5_000);
  writeFileSync(join(c.root, "app.pid"), `${heldBy}\n`);
  c.launchd.calls.length = 0;
  const lines: string[] = [];
  await replaceTheOldHost({ system: c.system(app), version: "1.4.0", dire: (l) => lines.push(l) });
  assert.ok(alive(heldBy) && alive(stranger.pid));
  assert.deepEqual(c.launchd.calls.filter((call) => !call.startsWith("launchctl print")), []);
  assert.match(lines.join("\n"), /left alone — process \d+ does not run the host of/);
});

test("two apps opened at once replace the host once: one host and one kitchen on the station directory, then and after", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsInstalled(old);
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  const [a, b] = await Promise.all([c.open(installed), c.open(installed)]);
  assert.deepEqual([a, b], [{ par: "launchd" }, { par: "launchd" }]);
  await assertRunsFrom(c, installed, oldPid);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.equal(processesOf(`${installed.app}/app/src/station-background/host.ts`).length, 1, "one host");
  assert.equal(processesOf(`${process.execPath} ${installed.embedded}`).length, 1, "one kitchen");
  assert.equal(c.launchd.calls.filter((call) => call.startsWith("launchctl bootout")).length, 1, "the agent was replaced once");
  assert.ok(!existsSync(join(c.root, LOCK)), "the lock is released");
});

test("an app that quit in the middle of the replacement leaves a lock that the next one takes over, and the replacement is finished", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsInstalled(old);
  rmSync(old.app, { recursive: true });
  // L'app d'avant est morte après avoir pris le verrou.
  const dead = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => dead.once("exit", resolve));
  writeFileSync(join(c.root, LOCK), `${dead.pid}\n`);
  const installed = c.bundle("Brigade.app", "1.4.0");
  await c.open(installed);
  await assertRunsFrom(c, installed, oldPid);
  // Quittée entre le `bootout` et le `bootstrap` : plus d'agent chargé, plus d'hôte ; l'app suivante n'en lance qu'un.
  await c.launchd.executer("launchctl", ["bootout", `gui/501/${LABEL}`]);
  await jusqua(() => holdingOfTheStation(c.root) === undefined, 5_000);
  writeFileSync(join(c.root, LOCK), `${dead.pid}\n`);
  await c.open(installed);
  await jusqua(() => holdingOfTheStation(c.root) !== undefined, 10_000);
  // Un hôte qui démarre, trouve la station tenue et repart ne compte pas : on attend que le compte se pose.
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.equal(processesOf(`${installed.app}/app/src/station-background/host.ts`).filter((pid) => alive(pid)).length, 1);
});

test("on a blank Mac, the first opening starts the background kitchen through launchd with no error: the station directory is created before its lock", { skip: LINUX }, async (t) => {
  const c = oneComputer(t, { blank: true });
  const app = c.bundle("Brigade.app", "1.4.0");
  assert.equal(existsSync(c.root), false);
  assert.deepEqual(await c.open(app), { par: "launchd" });
  await jusqua(() => holdingOfTheStation(c.root) !== undefined, 10_000);
  assert.equal(existsSync(join(c.root, LOCK)), false, "the lock is released");
});

test("a live lock holds the second app until it is released", async (t) => {
  const root = repertoireTemporaire(t);
  const holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => holder.kill("SIGKILL"));
  writeFileSync(join(root, LOCK), `${holder.pid}\n`);
  await assert.rejects(underTheLock(root, async () => "ran", 300), /another app holds/);
  setTimeout(() => rmSync(join(root, LOCK)), 300);
  assert.equal(await underTheLock(root, async () => "ran", 5_000), "ran");
});

test("a kitchen that a person stopped stays stopped: with no host running, the replacement launches nothing", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  await c.open(app);
  await jusqua(() => holdingOfTheStation(c.root) !== undefined, 10_000);
  const pid = holdingOfTheStation(c.root) ?? 0;
  // « Quit the station » : launchd arrête l'agent et l'hôte, avec la cuisine.
  await c.launchd.executer("launchctl", ["bootout", `gui/501/${LABEL}`]);
  await jusqua(() => !alive(pid), 5_000);
  c.launchd.calls.length = 0;
  assert.equal(await replaceTheOldHost({ system: c.system({ ...app, host: app.host }), version: "1.5.0", dire: () => {} }), undefined);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  assert.equal(holdingOfTheStation(c.root), undefined);
  assert.deepEqual(c.launchd.calls.filter((call) => !call.startsWith("launchctl print")), []);
  assert.equal(processesOf(`${process.execPath} ${app.embedded}`).length, 0, "no kitchen");
});

// #4885 — le remplacement échoue : une cuisine d'une app dont le runtime ne se met jamais en service.
const BROKEN_KITCHEN = "process.exit(1);\n";
const bootouts = (c: ReturnType<typeof oneComputer>) => c.launchd.calls.filter((call) => call.startsWith("launchctl bootout")).length;
const plistOf = (c: ReturnType<typeof oneComputer>) => join(c.home, "Library", "LaunchAgents", `${LABEL}.plist`);

test("a replacement that fails puts the old kitchen back when its files exist, says so in one line, and is tried once more at the next opening, then not until the next update", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  const oldPid = await c.runAsInstalled(old);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && existsSync(join(c.root, "en-service")), 10_000);
  const relay = Number(readFileSync(join(c.root, "relay.pid"), "utf8"));
  const oldPlist = readFileSync(plistOf(c), "utf8");
  const broken = c.bundle("Brigade.app", "1.4.0", undefined, BROKEN_KITCHEN);
  const lines: string[] = [];
  const open = (b: typeof broken) => openTheStation({ system: c.system(b), version: b.version, dire: (l) => lines.push(l), attenteMs: 3_000 });
  // Premier essai : il échoue, l'ancienne cuisine repart de ses fichiers.
  const first = await open(broken);
  assert.ok("refus" in first && /did not take over/.test(first.refus), JSON.stringify(first));
  const host = holdingOfTheStation(c.root) ?? assert.fail("the old kitchen was not started again");
  assert.notEqual(host, oldPid);
  assert.ok(lookAtTheHost(host).script?.startsWith(old.app), "the host runs from the old app again");
  await jusqua(() => { try { return JSON.parse(readFileSync(join(c.root, "en-service"), "utf8")).version === "1.2.4" && alive(JSON.parse(readFileSync(join(c.root, "en-service"), "utf8")).pid); } catch { return false; } }, 10_000);
  assert.ok(alive(relay), "the agent under its relay was not stopped");
  assert.equal(readFileSync(plistOf(c), "utf8"), oldPlist, "the agent's definition is the old one again");
  // Une ligne, avec la version qui tourne et la cause.
  const line = lineOfTheOlderKitchen(c.root, "1.4.0") ?? assert.fail("no line");
  assert.equal(line.line, "This computer's kitchen still runs 1.2.4. The update to 1.4.0 failed.");
  assert.match(line.detail, /the new host did not take over/);
  assert.equal(readTheFailure(c.root)?.essais, 1);
  // Ouverture suivante : un seul nouvel essai, qui échoue de même.
  const before = bootouts(c);
  await open(broken);
  assert.ok(bootouts(c) > before, "the next opening tried again");
  assert.equal(readTheFailure(c.root)?.essais, 2);
  assert.ok(holdingOfTheStation(c.root) !== undefined && lookAtTheHost(holdingOfTheStation(c.root) ?? 0).script?.startsWith(old.app));
  // Les ouvertures d'après ne touchent à rien.
  c.launchd.calls.length = 0;
  const third = await open(broken);
  assert.ok("refus" in third && /not tried again/.test(third.refus), JSON.stringify(third));
  await open(broken);
  assert.deepEqual(c.launchd.calls.filter((call) => !call.startsWith("launchctl print")), [], "no replacement, no reload");
  assert.equal(readTheFailure(c.root)?.essais, 2);
  // Une mise à jour : un nouvel essai, qui réussit ; l'échec est oublié.
  const fixed = c.bundle("Brigade.app.3", "1.4.1");
  await open(fixed);
  await jusqua(() => lineOfTheOlderKitchen(c.root, "1.4.1") === undefined && readStateOfBackground(c.root)?.version === "1.4.1", 30_000);
  assert.ok(!existsSync(join(c.root, FAILURE)));
  assert.ok(alive(relay));
});

test("a replacement that fails when the old kitchen's files are gone starts nothing again, stops the failing agent, and is not retried in a loop", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  await c.runAsInstalled(old);
  const relay = Number(readFileSync(join(c.root, "relay.pid"), "utf8"));
  rmSync(old.app, { recursive: true });
  const broken = c.bundle("Brigade.app", "1.4.0", undefined, BROKEN_KITCHEN);
  const lines: string[] = [];
  const open = () => openTheStation({ system: c.system(broken), version: "1.4.0", dire: (l) => lines.push(l), attenteMs: 3_000 });
  const first = await open();
  assert.ok("refus" in first && /files of the old kitchen are gone/.test(first.refus), JSON.stringify(first));
  assert.equal(holdingOfTheStation(c.root), undefined, "nothing runs: the failing host was stopped, the old kitchen cannot start");
  assert.ok(!c.launchd.agents.has(LABEL), "the agent is not loaded, so launchd does not retry it in a loop");
  assert.ok(alive(relay), "the agent under its relay was not stopped");
  assert.equal(readTheFailure(c.root)?.essais, 1);
  assert.match(lines.join("\n"), /files of the old kitchen are gone/);
  // Rien ne tourne : l'ouverture suivante n'a plus d'hôte à remplacer, elle inscrit la station une fois, sans boucle.
  c.launchd.calls.length = 0;
  await open();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  assert.equal(c.launchd.calls.filter((call) => call.startsWith("launchctl bootstrap")).length, 1, c.launchd.calls.join("\n"));
  assert.equal(c.launchd.calls.filter((call) => call.startsWith("launchctl bootout")).length, 0);
});

test("a kitchen that a person stopped while it was replaced is not started again by the failure handling", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  const oldPid = await c.runAsInstalled(old);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4", 10_000);
  const broken = c.bundle("Brigade.app", "1.4.0", undefined, BROKEN_KITCHEN);
  const opening = openTheStation({ system: c.system(broken), version: "1.4.0", dire: () => {}, attenteMs: 6_000 });
  // La personne arrête la station (« Quit the station ») quand le nouvel hôte tourne, avant la fin de l'attente.
  await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== oldPid, 30_000);
  await c.launchd.executer("launchctl", ["bootout", `gui/501/${LABEL}`]);
  c.launchd.calls.length = 0;
  await opening;
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(holdingOfTheStation(c.root), undefined, "the stopped kitchen stays stopped");
  assert.ok(!c.launchd.calls.some((call) => call.startsWith("launchctl bootstrap")), c.launchd.calls.join("\n"));
  assert.equal(processesOf(`${process.execPath} ${old.embedded}`).length, 0, "no old kitchen");
});

// Sous Linux et Windows, l'hôte n'a pas de gestionnaire de services (#4884) : l'app le lance, détaché, par background.ts. Un
// ordinateur y est le même, sans faux launchd : `executer` échoue si l'app s'en sert, et `lancer` lance le vrai hôte.
function oneComputerOfLinux(t: TestContext, platform: NodeJS.Platform = "linux") {
  const c = oneComputer(t);
  const used: string[] = [];
  type Bundle = { host: string; embedded: string };
  const env = { ...process.env, ...CACHE_OF_COMPILATION };
  // Le lanceur de l'app (background.ts), qui joue le point d'entrée de l'app installée — ici celui du faux paquet.
  const launcher = (b: Bundle) => () => void spawn(process.execPath, [b.host, c.root, b.embedded], { detached: true, stdio: "ignore", env }).unref();
  const machine = (b: Bundle, executer?: System["executer"]): System => ({ ...c.system(b), plateforme: platform, executer: executer ?? (async (command, args) => (used.push([command, ...args].join(" ")), { code: 1, sortie: "no service manager" })) });
  // Un hôte d'une version d'avant, lancé comme l'app le lançait : détaché, sa cuisine sous lui, son agent sous son relais.
  const runAsLaunched = async (b: Bundle, entry = b.host) => {
    const child = spawn(process.execPath, [entry, c.root, b.embedded], { detached: true, stdio: "ignore", cwd: join(c.machine, "cwd"), env });
    child.unref();
    await jusqua(() => holdingOfTheStation(c.root) !== undefined && existsSync(join(c.root, "relay.pid")), 10_000);
    return holdingOfTheStation(c.root) ?? assert.fail("no host");
  };
  const open = (b: { host: string; embedded: string; version: string }, over: { attenteMs?: number; plateforme?: NodeJS.Platform } = {}) => openTheStation({ system: { ...machine(b), plateforme: over.plateforme ?? platform }, version: b.version, dire: () => {}, lancer: launcher(b), ...(over.attenteMs === undefined ? {} : { attenteMs: over.attenteMs }) });
  return { ...c, used, machine2: machine, runAsLaunched, open, launcher };
}

test("on Linux, a host without this code, run from a removed copy of the app, is stopped by the signal that quits the station and replaced by the host and kitchen of the installed 1.4.0; the agent under its relay is collected", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsLaunched(old);
  const relay = Number(readFileSync(join(c.root, "relay.pid"), "utf8"));
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  const lines: string[] = [];
  const registration = await openTheStation({ system: c.machine2(installed), version: "1.4.0", dire: (l) => lines.push(l), lancer: c.launcher(installed) });
  assert.deepEqual(registration, { par: "aucune" });
  const { kitchen } = await assertRunsFrom(c, installed, oldPid);
  assert.match(lines.join("\n"), /is replaced through the app's own launcher — its version is unknown; its script/);
  assert.deepEqual(c.used, [], "no service manager is run: the host has none on Linux");
  assert.ok(alive(relay), "the relay survives the replacement");
  assert.equal(Number(readFileSync(join(c.root, "relay.pid"), "utf8")), relay, "no second relay");
  writeFileSync(join(c.root, "go"), "");
  await jusqua(() => existsSync(join(c.root, "collected")), 10_000);
  assert.equal(readFileSync(join(c.root, "collected"), "utf8"), "1.4.0");
  assert.ok(alive(kitchen));
});

test("on Linux, a host that carries this code but runs 1.2.4 in an app updated in place is replaced, and one at the app's version is left running", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const app = c.bundle("Brigade.app", "1.2.4");
  const oldPid = await c.runAsLaunched(app);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4", 10_000);
  writeFileSync(join(app.app, "runtime", "package.json"), JSON.stringify({ name: "brigade-runtime", version: "1.4.0" }));
  await c.open({ ...app, version: "1.4.0" });
  await assertRunsFrom(c, { app: app.app, version: "1.4.0" }, oldPid);
  const pid = holdingOfTheStation(c.root);
  await c.open({ ...app, version: "1.4.0" });
  assert.equal(holdingOfTheStation(c.root), pid, "the up-to-date host keeps its pid");
  assert.ok(alive(pid));
});

test("on Linux, a replacement that fails after the old host was stopped relaunches that host from its command line when its files exist, and relaunches nothing when they are gone", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const app = c.bundle("Brigade.app", "1.2.4");
  const oldPid = await c.runAsLaunched(app);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4", 10_000);
  writeFileSync(join(app.app, "runtime", "package.json"), JSON.stringify({ name: "brigade-runtime", version: "1.4.0" }));
  const lines: string[] = [];
  // Le lanceur de l'app ne lance rien : le nouvel hôte ne prend jamais la station.
  const why = await replaceTheOldHost({ system: c.machine2(app), version: "1.4.0", dire: (l) => lines.push(l), lancer: () => {}, attenteMs: 3_000 });
  assert.match(why ?? "", /did not take over/);
  assert.ok(!alive(oldPid), "the old host was stopped");
  const back = await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== oldPid, 10_000).then(() => holdingOfTheStation(c.root));
  assert.ok(back !== undefined && alive(back), "the old host runs again");
  assert.match(lines.join("\n"), /the old host \(1\.2\.4\) runs again/);
  assert.equal(readTheFailure(c.root)?.essais, 1);
  process.kill(back, "SIGTERM");
  await jusqua(() => !alive(back) && holdingOfTheStation(c.root) === undefined, 10_000);
  rmSync(join(c.root, FAILURE), { force: true });

  // Les fichiers de l'ancien hôte n'existent plus : rien n'est relancé.
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const gonePid = await c.runAsLaunched(old);
  rmSync(old.app, { recursive: true });
  const text: string[] = [];
  const reason = await replaceTheOldHost({ system: c.machine2(app), version: "1.4.0", dire: (l) => text.push(l), lancer: () => {}, attenteMs: 1_000 });
  assert.match(reason ?? "", /the files of the old host are gone: it is not started again/);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  assert.ok(!alive(gonePid));
  assert.equal(holdingOfTheStation(c.root), undefined, "nothing was relaunched");
});

test("on Linux, a new host whose kitchen fails is stopped before the old host is relaunched: the old host, its kitchen and its relay come back, and with the old files gone nothing runs", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const app = c.bundle("Brigade.app", "1.2.4");
  const oldPid = await c.runAsLaunched(app);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && existsSync(join(c.root, "en-service")), 10_000);
  const relay = Number(readFileSync(join(c.root, "relay.pid"), "utf8"));
  // Le nouvel hôte, du paquet installé 1.4.0, a une cuisine qui échoue : il prend la station et la relance en boucle.
  const broken = c.bundle("Brigade.app.nouvelle", "1.4.0", undefined, BROKEN_KITCHEN);
  let newPid: number | undefined;
  const launch = async () => {
    c.launcher(broken)();
    await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== oldPid, 10_000);
    newPid = holdingOfTheStation(c.root);
  };
  const lines: string[] = [];
  const why = await replaceTheOldHost({ system: c.machine2(broken), version: "1.4.0", dire: (l) => lines.push(l), lancer: launch, attenteMs: 3_000 });
  assert.match(why ?? "", /did not take over/);
  assert.ok(newPid !== undefined && !alive(newPid), "the new host was stopped");
  assert.match(lines.join("\n"), /the new host \(pid \d+\) did not serve its kitchen and was stopped/);
  const back = holdingOfTheStation(c.root);
  assert.ok(back !== undefined && back !== newPid && alive(back), "the old host runs again");
  assert.match(lines.join("\n"), /the old host \(1\.2\.4\) runs again/);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && alive(Number(readFileSync(join(c.root, "relay.pid"), "utf8"))), 10_000);
  assert.ok(alive(relay), "the relay survives");
  assert.equal(readTheFailure(c.root)?.essais, 1);
  process.kill(back, "SIGTERM");
  await jusqua(() => !alive(back) && holdingOfTheStation(c.root) === undefined, 10_000);

  // Les fichiers de l'ancien hôte n'existent plus : le nouvel hôte est arrêté, rien ne tourne.
  rmSync(join(c.root, FAILURE), { force: true });
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const gonePid = await c.runAsLaunched(old);
  rmSync(old.app, { recursive: true });
  newPid = undefined;
  const reason = await replaceTheOldHost({ system: c.machine2(broken), version: "1.4.0", dire: () => {}, lancer: launch, attenteMs: 1_000 });
  assert.match(reason ?? "", /the files of the old host are gone: it is not started again/);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  assert.ok(!alive(gonePid));
  assert.ok(newPid !== undefined && !alive(newPid), "the new host was stopped");
  assert.equal(holdingOfTheStation(c.root), undefined, "nothing runs");
});

test("on Linux, a process that holds the station but is not its host is never stopped, nor is anything launched", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", c.root], { stdio: "ignore" });
  t.after(() => stranger.kill("SIGKILL"));
  await jusqua(() => lookAtTheProcess(stranger.pid ?? 0) !== undefined, 10_000);
  writeFileSync(join(c.root, "app.pid"), `${stranger.pid}\n`);
  const lines: string[] = [];
  let launched = 0;
  await replaceTheOldHost({ system: c.machine2(app), version: "1.5.0", dire: (l) => lines.push(l), lancer: () => void launched++ });
  assert.ok(alive(stranger.pid));
  assert.equal(launched, 0);
  assert.match(lines.join("\n"), /left alone — process \d+ does not run the host of/);
});

test("on Linux, a kitchen that a person stopped stays stopped: with no host running, the replacement launches nothing", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  const host = await c.runAsLaunched(app);
  // « Quit the station » : SIGTERM à l'hôte, qui arrête sa cuisine.
  process.kill(host, "SIGTERM");
  await jusqua(() => !alive(host) && holdingOfTheStation(c.root) === undefined, 10_000);
  let launched = 0;
  assert.equal(await replaceTheOldHost({ system: c.machine2(app), version: "1.5.0", dire: () => {}, lancer: () => void launched++ }), undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(launched, 0);
  assert.equal(holdingOfTheStation(c.root), undefined);
  assert.equal(processesOf(`${process.execPath} ${app.embedded}`).length, 0, "no kitchen");
});

test("on Linux, two apps opened at once replace the host once: one host and one kitchen", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsLaunched(old);
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  await Promise.all([c.open(installed), c.open(installed)]);
  await assertRunsFrom(c, installed, oldPid);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.equal(processesOf(`${installed.app}/app/src/station-background/host.ts`).length, 1, "one host");
  assert.equal(processesOf(`${process.execPath} ${installed.embedded}`).length, 1, "one kitchen");
  assert.ok(!existsSync(join(c.root, LOCK)), "the lock is released");
});

test("on Windows, the old host and its kitchen are stopped by taskkill, the relay is not touched, and the app's launcher starts the installed host", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t, "win32");
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsLaunched(old);
  const relay = Number(readFileSync(join(c.root, "relay.pid"), "utf8"));
  const oldKitchen = (JSON.parse(readFileSync(join(c.root, "en-service"), "utf8")) as { pid: number }).pid;
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  const calls: string[] = [];
  // Windows n'a ni /proc ni signal : le faux `powershell.exe` dit le parent d'un process, le faux `taskkill` le tue.
  const executer: System["executer"] = async (command, args) => {
    calls.push([command, ...args].join(" "));
    const pid = Number(/ProcessId=(\d+)|\/PID (\d+)/.exec(args.join(" "))?.slice(1).find(Boolean));
    if (command === "powershell.exe") return { code: 0, sortie: `${/\) \S+ (\d+)/.exec(readFileSync(`/proc/${pid}/stat`, "utf8"))?.[1]}\r\n` };
    if (command === "taskkill") return process.kill(Number(args[1]), "SIGKILL") === true ? { code: 0, sortie: "" } : { code: 1, sortie: "" };
    return { code: 1, sortie: "unexpected" };
  };
  const vu = (pid: number) => {
    const seen = lookAtTheProcess(pid);
    return seen === undefined ? undefined : { ...seen, cwd: null };
  };
  const why = await replaceTheOldHost({ system: c.machine2(installed, executer), version: "1.4.0", dire: () => {}, lancer: c.launcher(installed), vu });
  assert.equal(why, undefined);
  await assertRunsFrom(c, installed, oldPid);
  assert.ok(calls.some((call) => call === `taskkill /PID ${oldPid} /F`) && calls.some((call) => call === `taskkill /PID ${oldKitchen} /F`), calls.join("\n"));
  assert.ok(!alive(oldKitchen), "the old kitchen is stopped");
  assert.ok(alive(relay), "the relay survives");
});

test("on a platform without a host (a phone), nothing is looked at, stopped or launched, even for a stale process on the station mark", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t, "android" as NodeJS.Platform);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4", OLD_HOST);
  const oldPid = await c.runAsLaunched(old);
  const app = c.bundle("Brigade.app", "1.4.0");
  let launched = 0;
  assert.equal(await replaceTheOldHost({ system: c.machine2(app), version: "9.0.0", dire: () => assert.fail("it says nothing"), lancer: () => void launched++ }), undefined);
  assert.equal(launched, 0);
  assert.ok(alive(oldPid));
  assert.deepEqual(c.used, []);
});

test("on Linux, the station mark holds a process only when it names it and the process is the user's own", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  const s = c.machine2(app);
  const mine = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => mine.kill("SIGKILL"));
  writeFileSync(join(c.root, "app.pid"), `${mine.pid}\n`);
  assert.equal((await holderOf(s, mine.pid as number)).pid, mine.pid);
  // La marque en nomme un autre : ce process n'est pas tenu.
  writeFileSync(join(c.root, "app.pid"), `${process.pid}\n`);
  assert.equal((await holderOf(s, mine.pid as number)).pid, undefined);
  // Le process 1 n'est pas à l'utilisateur de l'app (sauf si le test tourne sous le même utilisateur) : même nommé par la marque, il n'est pas tenu.
  if (statSync("/proc/1").uid !== process.getuid?.()) {
    writeFileSync(join(c.root, "app.pid"), "1\n");
    assert.equal((await holderOf(s, 1)).pid, undefined);
  }
});

// #4972 — l'hôte dont le `node` ou le runtime a disparu : tenu par launchd il s'en va (launchd le relance) ; que launchd ne tient
// pas, il passe la station à l'hôte que launchd lance depuis le plist réécrit, puis s'en va.
const fondLog = (c: ReturnType<typeof oneComputer>) => (existsSync(join(c.root, "fond.log")) ? readFileSync(join(c.root, "fond.log"), "utf8") : "");
const killTheKitchen = async (c: ReturnType<typeof oneComputer>) => {
  await jusqua(() => typeof readInService(c.root)?.pid === "number", 10_000);
  process.kill(readInService(c.root)?.pid ?? 0, "SIGKILL");
};
// Un hôte que personne ne gère : lancé comme l'app le lance, sa sortie dans fond.log.
const runUnmanaged = async (c: ReturnType<typeof oneComputer>, b: { host: string; embedded: string }, extra: Record<string, string> = {}) => {
  const log = openSync(join(c.root, "fond.log"), "a");
  spawn(process.execPath, [b.host, c.root, b.embedded], { detached: true, stdio: ["ignore", log, log], cwd: join(c.machine, "cwd"), env: { ...process.env, ...CACHE_OF_COMPILATION, HOME: c.home, PATH: `${join(c.machine, "bin")}:${process.env.PATH}`, BRIGADE_HOTE_RELANCE_MS: "300", ...extra } }).unref();
  // `fond.json` doit porter la version : sans elle l'hôte est jugé périmé (version inconnue) et l'app le remplace au lieu de l'adopter.
  await jusqua(() => holdingOfTheStation(c.root) !== undefined && existsSync(join(c.root, "en-service")) && typeof readStateOfBackground(c.root)?.version === "string", 20_000);
  return holdingOfTheStation(c.root) ?? assert.fail("no host");
};
const writePlist = (c: ReturnType<typeof oneComputer>, b: { host: string; embedded: string }, node = process.execPath) => {
  const strings = [node, b.host, c.root, b.embedded].map((a) => `<string>${a}</string>`).join("");
  writeFileSync(plistOf(c), `<!-- ${BRAND} -->\n<array>${strings}</array><key>BRIGADE_STATION_DIR</key><string>${c.root}</string><key>HOME</key><string>${c.home}</string>\n`);
};

test("a host that launchd manages, whose runtime is gone, exits expecting launchd to restart it, and asks launchd for nothing", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  const oldPid = await c.runAsInstalled(old);
  await jusqua(() => existsSync(join(c.root, "en-service")), 10_000);
  const installed = c.bundle("Brigade.app", "1.4.0");
  rmSync(old.app, { recursive: true });
  c.launchd.calls.length = 0;
  await killTheKitchen(c);
  await jusqua(() => !alive(oldPid), 30_000);
  assert.match(readFileSync(join(c.machine, "launchd.log"), "utf8"), /launchd restarts it from its current definition/);
  assert.deepEqual(c.launchd.calls.filter((call) => !call.startsWith("launchctl print")), [], "a managed host asks nothing of launchd");
  assert.ok(existsSync(installed.host));
});

test("an unmanaged host whose runtime is gone hands the station to the host launchd starts from the current definition: never two kitchens, and the old host leaves", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  const oldPid = await runUnmanaged(c, old);
  const oldKitchen = (JSON.parse(readFileSync(join(c.root, "en-service"), "utf8")) as { pid: number }).pid;
  // La mise à jour remplace l'app pendant que l'hôte tourne : l'agent est réécrit, jamais chargé.
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  writePlist(c, installed);
  await killTheKitchen(c);
  await jusqua(() => !alive(oldPid), 30_000);
  const host = await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== oldPid, 30_000).then(() => holdingOfTheStation(c.root) ?? assert.fail("no host"));
  assert.equal(c.launchd.agents.get(LABEL)?.pid, host, "the host that holds the station is launchd's");
  await assertRunsFrom(c, installed, oldPid);
  assert.match(fondLog(c), /hands over to launchd/);
  assert.equal(processesOf(`${process.execPath} ${old.embedded}`).length, 0, "no old kitchen");
  assert.equal(processesOf(`${process.execPath} ${installed.embedded}`).length, 1, "one kitchen");
  assert.ok(!alive(oldKitchen));
});

test("an unmanaged host whose runtime is gone, with launchd unable to start a host, keeps running and says why in fond.log", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  const oldPid = await runUnmanaged(c, old, { BRIGADE_HOTE_PASSAGE_MS: "1500" });
  rmSync(old.app, { recursive: true });
  writePlist(c, c.bundle("Brigade.app", "1.4.0"), join(c.machine, "no-node"));
  await killTheKitchen(c);
  await jusqua(() => /could not be handed to launchd/.test(fondLog(c)), 30_000);
  assert.match(fondLog(c), /did not take the station within/);
  assert.ok(alive(oldPid), "the host keeps running");
  await jusqua(() => holdingOfTheStation(c.root) === oldPid, 10_000);
});

// Le 30 novembre : l'app 1.5.1 remplace l'hôte, launchd refuse l'ancienne et la nouvelle définition. L'inscription de l'app est
// alors un refus, et l'app ne lance jamais l'hôte hors de launchd (`launchTheBackground`) : elle repasse par launchd
// (`relancerParLaunchd`). L'hôte qui tient la station est celui de l'agent.
test("a replacement that launchd refuses never leaves the station to a host that launchd does not hold: the app starts it again through launchd", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.2.4");
  assert.deepEqual(await c.open(app), { par: "launchd" });
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && existsSync(join(c.root, "relay.pid")), 10_000);
  const oldPid = holdingOfTheStation(c.root) ?? assert.fail("no host");
  writeFileSync(join(app.app, "runtime", "package.json"), JSON.stringify({ name: "brigade-runtime", version: "1.4.0" }));
  c.launchd.state.refuse = true;
  const now = { ...app, version: "1.4.0" };
  let launchedOutside = 0;
  const background = holdTheStationOfBackground({
    racine: c.root,
    inscrire: () => c.open(now, { attenteMs: 2_000 }),
    // launchd accepte de nouveau quand l'app repasse par lui.
    relancerParLaunchd: () => {
      c.launchd.state.refuse = false;
      return c.open(now, { attenteMs: 2_000 });
    },
    lancer: () => {
      launchedOutside += 1;
      return launchTheBackground({ node: process.execPath, embarque: now.embedded, racine: c.root, env: { ...process.env, ...CACHE_OF_COMPILATION } });
    },
    appairer: async () => ({ refus: "not paired" }),
    dire: () => {},
    attenteMs: 30_000,
  });
  t.after(() => background.fermer());
  await background.pret;
  assert.equal(readTheFailure(c.root)?.version, "1.4.0", "the replacement was refused and noted");
  assert.equal(launchedOutside, 0, "the host is never launched outside launchd");
  const host = holdingOfTheStation(c.root) ?? assert.fail("no host runs");
  assert.notEqual(host, oldPid);
  const printed = await c.launchd.executer("launchctl", ["print", `gui/501/${LABEL}`]);
  assert.equal(Number(/pid = (\d+)/.exec(printed.sortie)?.[1]), host, "the host that holds the station is the one launchd holds");
});

// #4973 — l'app qui s'ouvre sur un hôte que launchd ne tient pas le passe sous launchd, sans arrêter les cooks ; un hôte que
// launchd tient est laissé tel quel.
const hostsOf = (c: ReturnType<typeof oneComputer>, b: { host: string }) => processesOf(`${b.host} ${c.root}`).filter((pid) => alive(pid));
const relayOf = (c: ReturnType<typeof oneComputer>) => Number(readFileSync(join(c.root, "relay.pid"), "utf8"));

test("the app that opens on an unmanaged host puts it under launchd: the cook behind its relay lives on and is collected, and there is never a second host or kitchen", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  const oldPid = await runUnmanaged(c, app);
  await jusqua(() => existsSync(join(c.root, "relay.pid")), 10_000);
  const relay = relayOf(c);
  assert.equal(c.launchd.agents.size, 0, "launchd manages nothing yet");
  let most = 0;
  let most_kitchens = 0;
  const sampler = setInterval(() => {
    most = Math.max(most, hostsOf(c, app).length);
    most_kitchens = Math.max(most_kitchens, processesOf(`${process.execPath} ${app.embedded}`).length);
  }, 5);
  t.after(() => clearInterval(sampler));
  assert.deepEqual(await c.open(app), { par: "launchd" });
  clearInterval(sampler);
  const host = holdingOfTheStation(c.root) ?? assert.fail("no host");
  assert.notEqual(host, oldPid);
  assert.ok(!alive(oldPid), "the unmanaged host is gone");
  assert.equal(c.launchd.agents.get(LABEL)?.pid, host, "the host that holds the station is launchd's");
  assert.ok(most <= 1, `never two hosts at once (saw ${most})`);
  assert.ok(most_kitchens <= 1, `never two kitchens at once (saw ${most_kitchens})`);
  assert.ok(alive(relay) && relayOf(c) === relay, "the cook's relay was neither stopped nor replaced");
  writeFileSync(join(c.root, "go"), "");
  await jusqua(() => existsSync(join(c.root, "collected")), 20_000);
  assert.ok(existsSync(join(c.root, "agent-result")), "the cook finished its work");
  assert.ok(!c.launchd.calls.some((call) => call.startsWith("launchctl bootout")), "nothing was unloaded from launchd");
});

test("the app that opens on a host launchd manages leaves it as it is", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const app = c.bundle("Brigade.app", "1.4.0");
  assert.deepEqual(await c.open(app), { par: "launchd" });
  await jusqua(() => existsSync(join(c.root, "relay.pid")) && readStateOfBackground(c.root)?.version === "1.4.0", 10_000);
  const managed = holdingOfTheStation(c.root) ?? assert.fail("no host");
  const relay = relayOf(c);
  c.launchd.calls.length = 0;
  assert.deepEqual(await c.open(app), { par: "launchd" });
  assert.equal(holdingOfTheStation(c.root), managed, "the same host holds the station");
  assert.equal(c.launchd.agents.get(LABEL)?.pid, managed);
  assert.ok(alive(managed) && relayOf(c) === relay && alive(relay));
  assert.ok(!c.launchd.calls.some((call) => /^launchctl (bootout|bootstrap)/.test(call)), "launchd was asked to unload or load nothing");
});

// #4971 — le retour à l'ancien hôte passe par la même attente et le même rejeu que le remplacement.
test("when the new host does not take over, putting the old kitchen back waits until launchd removed the new agent (#4971)", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  await c.runAsInstalled(old);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && existsSync(join(c.root, "en-service")), 10_000);
  const broken = c.bundle("Brigade.app", "1.4.0", undefined, BROKEN_KITCHEN);
  c.launchd.slow.removalMs = 1_500;
  c.launchd.calls.length = 0;
  const result = await openTheStation({ system: c.system(broken), version: "1.4.0", dire: () => {}, attenteMs: 3_000 });
  assert.ok("refus" in result && /did not take over/.test(result.refus), JSON.stringify(result));
  assert.ok(holdingOfTheStation(c.root) !== undefined, "the old kitchen runs again");
  const last = c.launchd.calls.map((call, i) => (call.startsWith("launchctl bootout") ? i : -1)).filter((i) => i >= 0).at(-1) ?? 0;
  const afterLast = c.launchd.calls.slice(last);
  assert.ok(afterLast.filter((call) => call.startsWith("launchctl print")).length >= 2, afterLast.join("\n"));
  assert.equal(afterLast.filter((call) => call.startsWith("launchctl bootstrap")).length, 1, afterLast.join("\n"));
  assert.equal(bootouts(c), 2, `no bootstrap was refused for an agent still loaded: ${c.launchd.calls.join("\n")}`);
  assert.equal(c.launchd.agents.size, 1);
});

test("when the new host does not take over, launchd's error 5 on the old kitchen is retried (#4971)", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  await c.runAsInstalled(old);
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.2.4" && existsSync(join(c.root, "en-service")), 10_000);
  const broken = c.bundle("Brigade.app", "1.4.0", undefined, BROKEN_KITCHEN);
  c.launchd.slow.refusals.left = 2;
  c.launchd.slow.refusals.afterBootouts = 2;
  const result = await openTheStation({ system: c.system(broken), version: "1.4.0", dire: () => {}, attenteMs: 3_000 });
  assert.ok("refus" in result && /did not take over/.test(result.refus), JSON.stringify(result));
  assert.ok(holdingOfTheStation(c.root) !== undefined, "the old kitchen runs again");
  assert.equal(c.launchd.slow.refusals.left, 0, "both refusals were met");
  assert.equal(c.launchd.agents.size, 1);
  assert.doesNotMatch(readTheFailure(c.root)?.pourquoi ?? "", /launchd refused the old kitchen/);
});

// #4976 — la matinée du 30 novembre 2026, du début à la fin, avec le faux launchd.
test("the morning of 30 November: error 5 on both definitions, launchd's instance ends with code 0, then the update to 1.6.1 while a host runs: one kitchen that launchd manages, never two hosts", { skip: LINUX }, async (t) => {
  const c = oneComputer(t);
  const hosts = (b: { host: string }) => processesOf(`${b.host} ${c.root}`).filter((pid) => alive(pid));
  // Avant 10:49 : l'app 1.5.0 est installée, son hôte est celui de launchd.
  const app = c.bundle("Brigade.app", "1.5.0");
  assert.deepEqual(await c.open(app), { par: "launchd" });
  await jusqua(() => readStateOfBackground(c.root)?.version === "1.5.0" && existsSync(join(c.root, "relay.pid")), 10_000);
  const before = holdingOfTheStation(c.root) ?? assert.fail("no host");
  const relay = relayOf(c);
  assert.equal(c.launchd.agents.get(LABEL)?.pid, before);
  // 10:49 : l'app passe en 1.5.1, ouverte ; launchd refuse la nouvelle définition et l'ancienne, « Bootstrap failed: 5 ».
  writeFileSync(join(app.app, "runtime", "package.json"), JSON.stringify({ name: "brigade-runtime", version: "1.5.1" }));
  c.launchd.state.refuse = true;
  const v151 = { ...app, version: "1.5.1" };
  const background = holdTheStationOfBackground({
    racine: c.root,
    inscrire: () => c.open(v151, { attenteMs: 2_000 }),
    lancer: () => launchTheBackground({ node: process.execPath, embarque: v151.embedded, racine: c.root, env: { ...process.env, ...CACHE_OF_COMPILATION } }),
    appairer: async () => ({ refus: "not paired" }),
    dire: () => {},
    attenteMs: 10_000,
  });
  t.after(() => background.fermer());
  await background.pret;
  assert.match(readTheFailure(c.root)?.pourquoi ?? "", /exit code 5/);
  assert.ok(c.launchd.calls.filter((call) => call.startsWith("launchctl bootstrap")).length >= 2, "refused for the new definition and for the old one");
  // Un hôte tourne pourtant, lancé par l'app hors de launchd.
  const unmanaged = await jusqua(() => holdingOfTheStation(c.root) !== undefined && holdingOfTheStation(c.root) !== before, 30_000).then(() => holdingOfTheStation(c.root) ?? assert.fail("no host"));
  assert.ok(!alive(before));
  assert.equal(c.launchd.agents.size, 0, "launchd holds nothing");
  // Launchd accepte de nouveau : son instance trouve la station tenue et finit avec le code 0 ; le service est chargé, sans process.
  c.launchd.state.refuse = false;
  c.launchd.state.exits.length = 0;
  assert.equal((await c.launchd.executer("launchctl", ["bootstrap", "gui/501", join(c.home, "Library", "LaunchAgents", `${LABEL}.plist`)])).code, 0);
  await jusqua(() => c.launchd.state.exits.length > 0, 20_000);
  assert.deepEqual(c.launchd.state.exits, [0]);
  assert.match(readFileSync(join(c.machine, "launchd.log"), "utf8"), /already runs \(pid \d+\) — no second one is started/);
  assert.equal(holdingOfTheStation(c.root), unmanaged, "the unmanaged host still holds the station");
  assert.notEqual(c.launchd.agents.get(LABEL)?.pid, unmanaged);
  background.fermer();
  // 11:21 : la mise à jour en 1.6.1 retire l'app 1.5.1 pendant que l'hôte tourne ; l'app qui s'ouvre le passe sous launchd.
  const v161 = c.bundle("Brigade.app.1.6.1", "1.6.1");
  rmSync(app.app, { recursive: true });
  let most = 0;
  let mostKitchens = 0;
  const sampler = setInterval(() => {
    const kitchens = processesOf(`${process.execPath} ${v161.embedded}`);
    // A host that finds the station held leaves at once without cooking ("no second one is started"), and launchd's next one may
    // start before it is gone: a host counts when a kitchen runs under it.
    most = Math.max(most, hosts(v161).filter((host) => kitchens.some((k) => descendsFrom(k, host))).length);
    mostKitchens = Math.max(mostKitchens, kitchens.length);
  }, 5);
  t.after(() => clearInterval(sampler));
  assert.deepEqual(await c.open(v161), { par: "launchd" });
  await assertRunsFrom(c, v161, unmanaged);
  clearInterval(sampler);
  const host = holdingOfTheStation(c.root) ?? assert.fail("no host");
  assert.equal(c.launchd.agents.get(LABEL)?.pid, host, "the host that runs is launchd's");
  assert.ok(most <= 1 && mostKitchens <= 1, `never two hosts or two kitchens (saw ${most} hosts, ${mostKitchens} kitchens)`);
  assert.equal(hosts(v161).length, 1);
  assert.ok(alive(relay) && relayOf(c) === relay, "the cook's relay was never stopped");
  assert.equal(readTheFailure(c.root), undefined, "the replacement succeeded: no failure is noted");
});

// #4975 — the rules of #4968 on Linux and Windows. A host there has no service manager: the replacement has nothing to wait for
// (no launchd), an unmanaged host is the normal case so there is nothing to adopt, and a host whose files are gone exits
// honestly and the app, not a manager, starts it again (the restart of a stopped kitchen is generic: restart.test.ts).
test("on Linux, a host whose runtime is gone exits without waiting for a manager that does not exist, and the open app starts the installed host: one host, one kitchen (#4975)", { skip: LINUX }, async (t) => {
  const c = oneComputerOfLinux(t);
  const old = c.bundle("Brigade.app.ancienne.1", "1.2.4");
  const log = openSync(join(c.root, "fond.log"), "a");
  spawn(process.execPath, [old.host, c.root, old.embedded], { detached: true, stdio: ["ignore", log, log], cwd: join(c.machine, "cwd"), env: { ...process.env, ...CACHE_OF_COMPILATION, HOME: c.home, BRIGADE_HOTE_RELANCE_MS: "300" } }).unref();
  await jusqua(() => holdingOfTheStation(c.root) !== undefined && existsSync(join(c.root, "en-service")) && typeof readStateOfBackground(c.root)?.version === "string", 20_000);
  const oldPid = holdingOfTheStation(c.root) ?? assert.fail("no host");
  rmSync(old.app, { recursive: true });
  const installed = c.bundle("Brigade.app", "1.4.0");
  await killTheKitchen(c);
  await jusqua(() => !alive(oldPid), 30_000);
  assert.match(fondLog(c), /no service manager restarts it, the app starts it again from its current files/);
  assert.doesNotMatch(fondLog(c), /launchd/);
  assert.equal(holdingOfTheStation(c.root), undefined, "the old host gave the station back");
  const station = holdTheStationOfBackground({ racine: c.root, inscrire: async () => ({ par: "aucune" }), lancer: c.launcher(installed), appairer: async () => ({ refus: "-" }), dire: () => {}, pasMs: 50, graceMs: 100, reessaiMs: 200, attenteMs: 20_000 });
  t.after(() => station.fermer());
  await assertRunsFrom(c, installed, oldPid);
  assert.equal(processesOf(`${process.execPath} ${old.embedded}`).length, 0, "no old kitchen");
  assert.equal(processesOf(`${process.execPath} ${installed.embedded}`).length, 1, "one kitchen");
  assert.deepEqual(c.used, [], "no service manager is run");
});

test("on Linux and Windows, an app that opens on a running host at its own version adopts nothing: no launchctl, no stop (#4975)", { skip: LINUX }, async (t) => {
  for (const platform of ["linux", "win32"] as const) {
    const c = oneComputerOfLinux(t, platform);
    const installed = c.bundle("Brigade.app", "1.4.0");
    const pid = await c.runAsLaunched(installed);
    await jusqua(() => readStateOfBackground(c.root)?.version === "1.4.0", 10_000);
    const lines: string[] = [];
    assert.equal(await adoptTheUnmanagedHost({ system: c.machine2(installed), version: "1.4.0", dire: (l) => lines.push(l) }), undefined);
    await c.open(installed);
    assert.equal(holdingOfTheStation(c.root), pid, `${platform}: the same host still holds the station`);
    assert.deepEqual(c.used, [], `${platform}: no service manager is run`);
    assert.deepEqual(lines, []);
    process.kill(pid, "SIGKILL");
  }
});
