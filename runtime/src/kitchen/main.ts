import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sleep, type RefusalCode, gitCli, footingGuard, projectsFile, readProjects, worktreesOf, type KitchenProject } from "../shared/index.ts"; import { station, failedReturnTeller } from "../supervision/index.ts";
import { machineProbes, startTurn, BASE_RULES, throughTheDoor, readProjectDeclaration, type HostRule } from "../sandbox/index.ts";
import { projectHosts, baseReader, launcherOf, ticketSandbox, proofRun, screenRun } from "../launch/index.ts";
import { enginesOfProject } from "../project-engines/index.ts";
import { ENGINES, engineBinary, engineSettings, engineSwitch, maskConsole } from "../engine/index.ts";
import { announceInService } from "../update/index.ts";
import { identityOf, stationPublisher } from "../account/index.ts";
import { terminalPublication } from "../terminal/index.ts";
import { readDoors } from "../station/index.ts";
import { ghCli, deniedOn } from "../code-host/index.ts";
import { capabilitiesOf, declaredTools, secretNames, serveTools } from "../tools/index.ts";
import { secretsOf, openKitchen, projectTurns } from "./index.ts";
import { watchSettings } from "../design/index.ts";
import { stationId, projectLock } from "../lock/index.ts";
import { stationRule } from "../stations/index.ts";
import { tokensCommand } from "../token-report/index.ts";

maskConsole();
const root = process.env.BRIGADE_STATION_DIR || (console.error("kitchen: BRIGADE_STATION_DIR is not set"), process.exit(2));
if (process.argv[2] === "tokens") process.exit(await tokensCommand(root, process.argv.slice(3)));
const TURN_MS = Number(process.env.BRIGADE_KITCHEN_TURN_SECONDS || 60) * 1000;
const claudeBin = engineBinary(process.env);
const portsFile = process.env.BRIGADE_STATION_PORTES;
const engines = engineSwitch({ engines: ENGINES, settings: engineSettings(process.env.BRIGADE_STATION_SETTINGS), file: join(root, "kitchen", "engine-quota.json") });
const log = (project: string) => (line: string) => console.log(`${new Date().toISOString()} ${project}: ${line}`);
const footing = footingGuard(log("kitchen"));
const newGh = () => ghCli(process.env.BRIGADE_GH_BIN || "gh", process.env);
function kitchenOf(project: KitchenProject) {
  const state = join(root, "kitchen", project.name);
  const git = footing.guarded(gitCli(process.env, project.clone));
  const portOf = () => (portsFile ? (readDoors(portsFile).projets[project.name] ?? null) : null);
  serveTools({ clone: project.clone, base: project.base, worktrees: worktreesOf(project), stateDir: join(state, "tools"), secretsFile: process.env.BRIGADE_SECRETS_FILE, screen: screenRun(project.clone), log: log(project.name) });
  const watched = watchSettings(git, project.clone, project.base, log(project.name));
  const engineOf = enginesOfProject(engines, watched.engines, ENGINES);
  const rule = stationRule(watched, root);
  let hosts: HostRule[] = BASE_RULES, declaration: string | null = null;
  const launcher = launcherOf({ project: project.name, env: process.env, binary: claudeBin, switch: engines, allowed: engineOf.allowed, state, clone: project.clone, worktrees: worktreesOf(project), hosts: () => hosts, declared: { declaration: () => declaration, etat: root, avertir: log(project.name) }, probes: machineProbes(claudeBin), portsFile, portOf, denied: () => deniedOn(watched.settings()?.providers?.codeHost) });
  if ("refused" in launcher) return launcher;
  return {
    engineWaiting: engineOf.waiting,
    lock: projectLock({ git, clone: project.clone, id: () => stationId(root), log: log(project.name) }),
    readBase: async () => {
      await watched.read();
      hosts = await projectHosts(git, project.clone, project.base, watched.settings()?.providers);
      declaration = await readProjectDeclaration(baseReader(git, project.clone, project.base));
      return rule.veto();
    },
    kitchen: openKitchen({
      repo: project.repo,
      ticketsRepo: project.ticketsRepo,
      base: project.base,
      clone: project.clone,
      worktrees: worktreesOf(project),
      state,
      gh: footing.guarded(newGh()),
      git,
      tools: {
        station: () => ({ name: stationId(root), capabilities: capabilitiesOf(process.env), secrets: secretNames(process.env.BRIGADE_SECRETS_FILE) }),
        declared: () => declaredTools(git, project.clone, project.base),
      },
      sandbox: ticketSandbox(project.clone, process.env),
      proof: proofRun(project.clone, process.env, process.platform, portOf),
      places: () => project.places,
      settings: watched.settings,
      secrets: secretsOf(process.env),
      log: log(project.name),
      launch: footing.guarded(rule.guard(launcher.launch)),
      finished: launcher.finished,
      quotaWait: engineOf.quotaWait,
      moveTickets: true,
    }),
  };
}

if (import.meta.main) {
  const stationPort = portsFile ? readDoors(portsFile).station : null;
  if (stationPort !== null) throughTheDoor(stationPort);
  try { stationId(root); } catch (error) { console.error(`kitchen: the station's ID is unusable — ${(error as Error).message}; every project is still served`); }
  type Served = Exclude<ReturnType<typeof kitchenOf>, { refused: string }>;
  const kitchens = new Map<string, Served>();
  const refusals = new Map<string, string>();
  const causes = new Map<string, RefusalCode>();
  const failures = new Map<string, { message: string; turns: number }>();
  const sorted = (pick: (served: Served) => unknown) => Object.fromEntries([...kitchens].flatMap(([name, served]) => { const value = pick(served); return value === null ? [] : [[name, value]]; }).sort());
  announceInService(root, () => ({ servis: [...kitchens.keys()], refuses: Object.fromEntries(refusals), ...(causes.size === 0 ? {} : { causes: Object.fromEntries(causes) }), locks: sorted((served) => served.lock.last()?.state ?? null), closers: sorted((served) => served.kitchen.closer()), engine: engines.state(), enginesWait: sorted((served) => served.engineWaiting()) }), { dire: console.error, intervalleMs: Math.min(TURN_MS, 2000) });
  let names: string[] = [];
  const stationGh = newGh(); const publish = stationPublisher({ root, gh: stationGh, engine: engines.state, identity: identityOf(process.env), projects: () => names, documents: terminalPublication(root, stationGh, () => names), say: console.error });
  const tellFailedReturn = failedReturnTeller({ dir: process.env.BRIGADE_MISE_A_JOUR_DIR, root, gh: stationGh, station: identityOf(process.env).nom, say: console.error });
  const file = projectsFile(root);
  const serve = projectTurns(log);
  async function turnOf(name: string, served: Served): Promise<void> {
    try {
      await served.lock.check(); const why = await served.readBase();
      if (why !== null) return void [refusals.set(name, why.text), causes.set(name, why.code)];
      await served.kitchen.turn(); failures.delete(name);
    } catch (error) {
      const message = (error as Error).message, turns = (failures.get(name)?.message === message ? failures.get(name)!.turns : 0) + 1;
      log(name)(`turn failed — ${message}`); failures.set(name, { message, turns });
      if (turns >= 2) refusals.set(name, `turn failed ${turns} times in a row — ${message}`);
    }
  }
  for (;; await sleep(TURN_MS)) {
    if (!(await station.round(TURN_MS))) continue;
    let projects: KitchenProject[] = [];
    try { projects = readProjects(readFileSync(file, "utf8"), root); } catch (error) { console.error(`kitchen: ${file} unreadable — ${(error as Error).message}`); }
    names = projects.map((project) => project.name);
    void publish(); void tellFailedReturn();
    footing.check();
    startTurn(claudeBin);
    for (const project of projects) {
      let served: ReturnType<typeof kitchenOf>; try { served = kitchens.get(project.name) ?? kitchenOf(project); } catch (error) { served = { refused: `not opened — ${(error as Error).message}` }; }
      causes.delete(project.name);
      if ("refused" in served) {
        if (refusals.get(project.name) !== served.refused) log(project.name)(served.refused); refusals.set(project.name, served.refused);
        const cause = (served as { cause?: RefusalCode }).cause; if (cause !== undefined) causes.set(project.name, cause);
      } else { refusals.delete(project.name); kitchens.set(project.name, served); }
    }
    serve(projects.flatMap((project) => { const served = kitchens.get(project.name); return served === undefined ? [] : [{ name: project.name, turn: () => turnOf(project.name, served) }]; }));
  }
}
