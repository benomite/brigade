// The kitchen's entry point on a station: one loop that serves every project of `<BRIGADE_STATION_DIR>/kitchen/projects`
// (format in projects.ts, read at every turn: no restart). Settings: `.brigade/kitchen.json` on the base branch (design/review-file.ts): {"risk": ["runtime/"], "release": "auto"|"chef", "design": "auto"|"chef", "screens": []}.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sleep } from "../sleep.ts"; import { station } from "../station-pause.ts";
import { sondesDeLaMachine, startTurn } from "../bac-a-sable/detection.ts";
import { projectHosts } from "../bac-a-sable/kitchen-sandbox.ts";
import { ENGINES, engineBinary, engineSettings, engineSwitch, maskConsole } from "../engine/index.ts";
import { annoncerEnService } from "../mise-a-jour/en-service.ts";
import { failedReturnTeller } from "../mise-a-jour/failed-return.ts";
import { identityOf, stationPublisher } from "../account/github/publication.ts";
import { REGLES_DE_BASE, passerParLaPorte, type Regle } from "../reseau.ts";
import type { RefusalCode } from "../projets/refusal-codes.ts";
import { lirePortes } from "../station/portes.ts";
import { ghCli } from "../code-host/github/gh.ts";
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
import { projectTurns } from "../project-turns.ts";
import { projectsFile, readProjects, worktreesOf, type KitchenProject } from "../shared/projects.ts";
import { deniedOn } from "../code-host/denied.ts";
import { gestures } from "../code-host/registry.ts";
import { GITHUB } from "../shared/providers.ts";
import { conversationChannel } from "../shared/conversation-channel.ts";
import { callOfGh, gistTransport, rawByFetch } from "../account/github/gist-transport.ts";
import { stationSecond, viewsOf } from "../second/station-second.ts";
import { depositView } from "../second/station-view.ts";
import { hooksOfBlockage } from "../shared/second/hook-of-blockage.ts";
import { hooksOfParking } from "../shared/second/hook-of-parking.ts";
import { hooksOfTheFile } from "../shared/second/hook-of-the-file.ts";
import { ROLE_OF_SECOND, settingsOfSecond } from "../shared/second/launch.ts";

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
  const portOf = () => (portsFile ? (lirePortes(portsFile).projets[project.name] ?? null) : null);
  // A cook asks the kitchen for its project's tools (`.brigade/tools.json`); the kitchen runs them, with their secret, outside the cook's sandbox.
  serveTools({ clone: project.clone, base: project.base, worktrees: worktreesOf(project), stateDir: join(state, "tools"), secretsFile: process.env.BRIGADE_SECRETS_FILE, log: log(project.name) });
  const watched = watchSettings(git, project.clone, project.base, log(project.name));
  let hosts: Regle[] = REGLES_DE_BASE;
  const launcher = launcherOf({ project: project.name, env: process.env, binary: claudeBin, switch: engines, state, clone: project.clone, worktrees: worktreesOf(project), hosts: () => hosts, probes: sondesDeLaMachine(claudeBin), portsFile, portOf, denied: () => deniedOn(watched.settings()?.providers?.codeHost) });
  if ("refused" in launcher) return launcher;
  const quotaWait = () => { const chosen = engines.choose(); return "waitUntil" in chosen ? chosen.waitUntil : null; };
  // The second of this station answers the chef from the project's conversation channel (docs/runtime/the-station-second.md).
  const stationName = (() => { try { return stationId(root); } catch { return null; } })();
  const ghBin = process.env.BRIGADE_GH_BIN || "gh", node = process.execPath;
  const cible = { nom: project.name, depot: project.repo };
  const second = stationName === null ? null : stationSecond({
    state, clone: project.clone, base: project.base, git, quotaWait, log: log(project.name), finished: launcher.finished, launch: launcher.launch,
    turn: { role: ROLE_OF_SECOND, settings: settingsOfSecond(hooksOfTheFile({ node, gh: "gh", cible, script: fileURLToPath(new URL("../second/station-file.ts", import.meta.url)) }), hooksOfBlockage({ node, cible, views: viewsOf(state) }), hooksOfParking({ node, cible, script: fileURLToPath(new URL("../second/station-parking.ts", import.meta.url)) })) },
    deposit: (views) => depositView(gestures(stationGh, project.repo, () => watched.settings()?.providers ?? GITHUB, undefined, undefined, project.ticketsRepo), project.name, views),
    channel: async () => {
      const transport = gistTransport(callOfGh(ghBin, process.env), rawByFetch);
      const id = await transport.repositoryId(project.repo);
      if (id === null) throw new Error(`GitHub does not say the ID of ${project.repo}`);
      channel ??= conversationChannel({ transport, project: id, where: "station", station: stationName, now: Date.now, quotaPause: () => quotaWait() !== null, random: () => Math.random().toString(36).slice(2, 10).padEnd(4, "0"), sleep });
      return channel;
    },
  });
  let channel: ReturnType<typeof conversationChannel> | undefined;
  const stationGh = footing.guarded(ghCli(ghBin, process.env));
  return {
    second,
    // Taken if it has never existed and reported, but not enforced yet: every turn runs, whatever it says.
    lock: projectLock({ git, clone: project.clone, id: () => stationId(root), log: log(project.name) }),
    // What the base branch declares, read before each turn. A read stopped at its limit fails the turn: risk and release stay.
    readBase: async () => {
      await watched.read();
      hosts = await projectHosts(git, project.clone, project.base, watched.settings()?.providers);
    },
    kitchen: openKitchen({
      repo: project.repo,
      ticketsRepo: project.ticketsRepo,
      base: project.base,
      clone: project.clone,
      worktrees: worktreesOf(project),
      state,
      gh: stationGh,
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
      launch: footing.guarded(launcher.launch),
      finished: launcher.finished,
      quotaWait,
      moveTickets: true,
    }),
  };
}

if (import.meta.main) {
  // On a station whose service may only reach localhost, the kitchen's own `gh` and `git` go through its gate too.
  const stationPort = portsFile ? lirePortes(portsFile).station : null;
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
  annoncerEnService(root, () => ({ servis: [...kitchens.keys()], refuses: Object.fromEntries(refusals), ...(causes.size === 0 ? {} : { causes: Object.fromEntries(causes) }), locks: sorted((served) => served.lock.last()?.state ?? null), closers: sorted((served) => served.kitchen.closer()), engine: engines.state() }), { dire: console.error, intervalleMs: Math.min(TURN_MS, 2000) });
  // Each turn looks whether the engine in service changed or a beat has passed (the publisher writes only then).
  let names: string[] = [];
  const stationGh = ghCli(process.env.BRIGADE_GH_BIN || "gh", process.env); const publish = stationPublisher({ root, gh: stationGh, engine: engines.state, identity: identityOf(process.env), projects: () => names, say: console.error });
  const tellFailedReturn = failedReturnTeller({ dir: process.env.BRIGADE_MISE_A_JOUR_DIR, root, gh: stationGh, station: identityOf(process.env).nom, say: console.error });
  const file = projectsFile(root);
  const serve = projectTurns(log); // each project's turns (turnOf, which never throws) run on their own: a slow one never delays another's (#6153)
  async function turnOf(name: string, served: Served): Promise<void> {
    try {
      await served.lock.check(); await served.readBase();
      await served.kitchen.turn(); failures.delete(name);
      // The second answers on its own: its failing never counts against the project's turn.
      await served.second?.turn().catch((error: Error) => log(name)(`second: turn failed — ${error.message}`));
    } catch (error) {
      const message = (error as Error).message, turns = (failures.get(name)?.message === message ? failures.get(name)!.turns : 0) + 1;
      log(name)(`turn failed — ${message}`); failures.set(name, { message, turns });
      if (turns >= 2) refusals.set(name, `turn failed ${turns} times in a row — ${message}`);
    }
  }
  for (;; await sleep(TURN_MS)) {
    if (!(await station.round(TURN_MS))) continue; // asleep or without network, the station pauses: no turn is taken, and nothing counts (station-pause.ts)
    let projects: KitchenProject[] = [];
    try { projects = readProjects(readFileSync(file, "utf8"), root); } catch (error) { console.error(`kitchen: ${file} unreadable — ${(error as Error).message}`); }
    names = projects.map((project) => project.name);
    void publish(); void tellFailedReturn();
    footing.check();
    startTurn(claudeBin);
    // Every project is opened (served or refused) before any turn runs: a long turn never hides the next projects from `en-service`, which the station's update waits for (#6149).
    for (const project of projects) {
      let served: ReturnType<typeof kitchenOf>; try { served = kitchens.get(project.name) ?? kitchenOf(project); } catch (error) { served = { refused: `not opened — ${(error as Error).message}` }; }
      if ("refused" in served) {
        if (refusals.get(project.name) !== served.refused) log(project.name)(served.refused); refusals.set(project.name, served.refused);
        const cause = (served as { cause?: RefusalCode }).cause; if (cause !== undefined) causes.set(project.name, cause); else causes.delete(project.name);
      } else { refusals.delete(project.name); causes.delete(project.name); kitchens.set(project.name, served); }
    }
    serve(projects.flatMap((project) => { const served = kitchens.get(project.name); return served === undefined ? [] : [{ name: project.name, turn: () => turnOf(project.name, served) }]; }));
  }
}
