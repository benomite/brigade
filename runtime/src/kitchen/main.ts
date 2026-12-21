// The kitchen's entry point on a station: one loop that serves every project of `<BRIGADE_STATION_DIR>/kitchen/projects`
// (format in projects.ts, read at every turn: no restart). Settings: `.brigade/kitchen.json` on the base branch (design/review-file.ts): {"risk": ["runtime/"], "release": "auto"|"chef", "design": "auto"|"chef", "screens": []}.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "../sleep.ts";
import { sondesDeLaMachine, startTurn } from "../bac-a-sable/detection.ts";
import { projectHosts } from "../bac-a-sable/kitchen-sandbox.ts";
import { ENGINES, engineBinary, engineSettings, engineSwitch, maskConsole } from "../engine/index.ts";
import { annoncerEnService } from "../mise-a-jour/en-service.ts";
import { failedReturnTeller } from "../mise-a-jour/failed-return.ts";
import { identityOf, stationPublisher } from "../account/github/publication.ts";
import { REGLES_DE_BASE, passerParLaPorte, type Regle } from "../reseau.ts";
import type { RefusalCode } from "../projets/refusal-codes.ts";
import { lirePortes } from "../station/portes.ts";
import { ghCli } from "./github.ts";
import { capabilitiesOf, declaredTools, secretNames } from "../ticket-tools.ts";
import { secretsOf } from "./secrets.ts";
import { launcherOf } from "../bac-a-sable/kitchen-launch.ts";
import { gitCli, openKitchen } from "./kitchen.ts";
import { watchSettings } from "../design/settings-of-base.ts";
import { footingGuard } from "../shared/restart-check.ts";
import { stationId } from "../lock/station-id.ts";
import { projectLock } from "../lock/project-lock.ts";
import { serveTools } from "../tools/serve.ts";
import { ticketSandbox } from "../bac-a-sable/ticket-sandbox.ts";
import { proofRun } from "../bac-a-sable/proof-run.ts";
import { projectsFile, readProjects, worktreesOf, type KitchenProject } from "../shared/projects.ts";

maskConsole();
const root = process.env.BRIGADE_STATION_DIR || (console.error("kitchen: BRIGADE_STATION_DIR is not set"), process.exit(2));
const TURN_MS = Number(process.env.BRIGADE_KITCHEN_TURN_SECONDS || 60) * 1000;
const claudeBin = engineBinary(process.env);
const portsFile = process.env.BRIGADE_STATION_PORTES;
// One switch for the station: every project's agents start on the engine it names (settings: `BRIGADE_STATION_SETTINGS`, the app's station-reglages.json).
const engines = engineSwitch({ engines: ENGINES, settings: engineSettings(process.env.BRIGADE_STATION_SETTINGS), file: join(root, "kitchen", "engine-quota.json") });

// Before any git, gh or agent launch: a vanished working directory or binary restarts the kitchen.
const footing = footingGuard((line) => console.log(`${new Date().toISOString()} kitchen: ${line}`));
const log = (project: string) => (line: string) => console.log(`${new Date().toISOString()} ${project}: ${line}`);
// The project's kitchen, or why it launches no agent.
function kitchenOf(project: KitchenProject) {
  const state = join(root, "kitchen", project.name);
  const git = footing.guarded(gitCli(process.env, project.clone));
  // Read at each launch: the gate may open the project's port after the kitchen started.
  const portOf = () => (portsFile && existsSync(portsFile) ? (lirePortes(portsFile).projets[project.name] ?? null) : null);
  // A cook asks the kitchen for its project's tools (`.brigade/tools.json`); the kitchen runs them, with their secret, outside the cook's sandbox.
  serveTools({ clone: project.clone, base: project.base, worktrees: worktreesOf(project), stateDir: join(state, "tools"), ...(process.env.BRIGADE_SECRETS_FILE ? { secretsFile: process.env.BRIGADE_SECRETS_FILE } : {}), log: log(project.name) });
  const watched = watchSettings(git, project.clone, project.base, log(project.name));
  let hosts: Regle[] = REGLES_DE_BASE;
  const launcher = launcherOf({ project: project.name, env: process.env, binary: claudeBin, switch: engines, state, clone: project.clone, worktrees: worktreesOf(project), hosts: () => hosts, probes: sondesDeLaMachine(claudeBin), portsFile, portOf, log: log(project.name) });
  if ("refused" in launcher) return launcher;
  return {
    // Taken if it has never existed and reported, but not enforced yet: every turn runs, whatever it says.
    lock: projectLock({ git, clone: project.clone, id: () => stationId(root), log: log(project.name) }),
    // What the base branch declares, read before each turn. A read stopped at its limit fails the turn: risk and release stay.
    readBase: async () => {
      await watched.read();
      hosts = await projectHosts(git, project.clone, project.base, watched.settings()?.providers);
    },
    kitchen: openKitchen({
      repo: project.repo,
      ...(project.ticketsRepo === undefined ? {} : { ticketsRepo: project.ticketsRepo }),
      base: project.base,
      clone: project.clone,
      worktrees: worktreesOf(project),
      state,
      gh: footing.guarded(ghCli(process.env.BRIGADE_GH_BIN || "gh", process.env)),
      git,
      tools: {
        station: () => ({ name: stationId(root), capabilities: capabilitiesOf(process.env), secrets: secretNames(process.env.BRIGADE_SECRETS_FILE) }),
        declared: () => declaredTools(git, project.clone, project.base),
      },
      sandbox: ticketSandbox(project.clone, process.env),
      proof: proofRun(project.clone, process.env),
      places: () => project.places,
      settings: watched.settings,
      secrets: secretsOf(process.env),
      log: log(project.name),
      launch: footing.guarded(launcher.launch),
      finished: launcher.finished,
      quotaWait: () => { const chosen = engines.choose(); return "waitUntil" in chosen ? chosen.waitUntil : null; },
      ended: launcher.ended,
      moveTickets: true,
    }),
  };
}

if (import.meta.main) {
  // On a station whose service may only reach localhost, the kitchen's own `gh` and `git` go through its gate too.
  const stationPort = portsFile && existsSync(portsFile) ? lirePortes(portsFile).station : null;
  if (stationPort !== null) passerParLaPorte(stationPort);
  // The station's own ID, read once: a problem is logged, and every project is still served.
  try { stationId(root); } catch (error) { console.error(`kitchen: the station's ID is unusable — ${(error as Error).message}; every project is still served`); }
  type Served = Exclude<ReturnType<typeof kitchenOf>, { refused: string }>;
  const kitchens = new Map<string, Served>();
  // A refused project is tried again each turn; its reason is logged when it changes.
  const refusals = new Map<string, string>();
  const causes = new Map<string, RefusalCode>();
  const failures = new Map<string, { message: string; turns: number }>(); // a turn failing the same way twice in a row shows with the refusals
  // What the station's update and the app wait for: this kitchen started, and the projects it serves (and, for the app, why a closer opens no closing issue, closer.ts).
  const sorted = (pick: (served: Served) => unknown) => Object.fromEntries([...kitchens].flatMap(([name, served]) => { const value = pick(served); return value === null ? [] : [[name, value]]; }).sort());
  const locks = () => sorted((served) => served.lock.last()?.state ?? null);
  const closers = () => sorted((served) => served.kitchen.closer());
  annoncerEnService(root, () => ({ servis: [...kitchens.keys()], refuses: Object.fromEntries(refusals), ...(causes.size === 0 ? {} : { causes: Object.fromEntries(causes) }), locks: locks(), closers: closers(), engine: engines.state() }), { dire: console.error, intervalleMs: Math.min(TURN_MS, 2000) });
  // Each turn looks whether the engine in service changed or a beat has passed (the publisher writes only then).
  let names: string[] = [];
  const stationGh = ghCli(process.env.BRIGADE_GH_BIN || "gh", process.env);
  const publish = stationPublisher({ root, gh: stationGh, engine: engines.state, identity: identityOf(process.env), projects: () => names, say: console.error });
  // On a box, the station's update directory (`BRIGADE_MISE_A_JOUR_DIR`): a return that failed too is told to the chef.
  const updateDir = process.env.BRIGADE_MISE_A_JOUR_DIR;
  const tellFailedReturn = updateDir ? failedReturnTeller({ dir: updateDir, root, gh: stationGh, station: identityOf(process.env).nom, say: console.error }) : async () => {};
  const file = projectsFile(root);
  const open = (project: KitchenProject) => { try { return kitchens.get(project.name) ?? kitchenOf(project); } catch (error) { return { refused: `not opened — ${(error as Error).message}` }; } };
  for (;;) {
    let projects: KitchenProject[] = [];
    try { projects = readProjects(readFileSync(file, "utf8"), root); } catch (error) { console.error(`kitchen: ${file} unreadable — ${(error as Error).message}`); }
    names = projects.map((project) => project.name);
    void publish();
    void tellFailedReturn();
    footing.check();
    startTurn(claudeBin);
    // Every project is opened (served or refused) before any turn runs: a long turn never hides the next projects from `en-service`, which the station's update waits for (#6149).
    const opened = projects.flatMap((project) => {
      const served = open(project);
      if ("refused" in served) {
        if (refusals.get(project.name) !== served.refused) log(project.name)(served.refused);
        refusals.set(project.name, served.refused);
        const cause = (served as { cause?: RefusalCode }).cause;
        if (cause !== undefined) causes.set(project.name, cause); else causes.delete(project.name);
        return [];
      }
      refusals.delete(project.name); causes.delete(project.name);
      kitchens.set(project.name, served);
      return [{ project, served }];
    });
    for (const { project, served } of opened) {
      try {
        await served.lock.check();
        await served.readBase();
        await served.kitchen.turn(); failures.delete(project.name);
      } catch (error) {
        const message = (error as Error).message, turns = (failures.get(project.name)?.message === message ? failures.get(project.name)!.turns : 0) + 1;
        log(project.name)(`turn failed — ${message}`); failures.set(project.name, { message, turns });
        if (turns >= 2) refusals.set(project.name, `turn failed ${turns} times in a row — ${message}`);
      }
    }
    await sleep(TURN_MS);
  }
}
