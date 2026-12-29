import { join } from "node:path";
import { gitCli, worktreesOf, type footingGuard, type KitchenProject } from "../shared/index.ts";
import { machineProbes, BASE_RULES, readProjectDeclaration, type HostRule } from "../sandbox/index.ts";
import { projectHosts, baseReader, launcherOf, ticketSandbox, proofRun, screenRun } from "../launch/index.ts";
import { enginesOfProject } from "../project-engines/index.ts";
import { ENGINES, type EngineSwitch } from "../engine/index.ts";
import { readDoors } from "../station/index.ts";
import { ghCli, deniedOn } from "../code-host/index.ts";
import { capabilitiesOf, declaredTools, secretNames, serveTools } from "../tools/index.ts";
import { secretsOf, openKitchen } from "../kitchen/index.ts";
import { watchSettings } from "../design/index.ts";
import { stationId, projectLock } from "../lock/index.ts";
import { secondOfProject } from "../second/index.ts";
import { stationRule } from "../stations/index.ts";

export type Station = { root: string; claudeBin: string; portsFile: string | undefined; engines: EngineSwitch; footing: ReturnType<typeof footingGuard>; log: (project: string) => (line: string) => void };

export function kitchenOfProject(project: KitchenProject, { root, claudeBin, portsFile, engines, footing, log }: Station) {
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
  const ghBin = process.env.BRIGADE_GH_BIN || "gh";
  const options = {
    repo: project.repo,
    ticketsRepo: project.ticketsRepo,
    base: project.base,
    clone: project.clone,
    worktrees: worktreesOf(project),
    state,
    gh: footing.guarded(ghCli(ghBin, process.env)),
    git,
    settings: watched.settings,
    log: log(project.name),
    launch: footing.guarded(rule.guard(launcher.launch)),
    finished: launcher.finished,
    quotaWait: engineOf.quotaWait,
  };
  return {
    second: secondOfProject({ ...options, name: project.name, root, ghBin }),
    engineWaiting: engineOf.waiting,
    lock: projectLock({ git, clone: project.clone, id: () => stationId(root), log: log(project.name) }),
    readBase: async () => {
      await watched.read();
      hosts = await projectHosts(git, project.clone, project.base, watched.settings()?.providers);
      declaration = await readProjectDeclaration(baseReader(git, project.clone, project.base));
      return rule.veto();
    },
    kitchen: openKitchen({
      ...options,
      tools: {
        station: () => ({ name: stationId(root), capabilities: capabilitiesOf(process.env), secrets: secretNames(process.env.BRIGADE_SECRETS_FILE) }),
        declared: () => declaredTools(git, project.clone, project.base),
      },
      sandbox: ticketSandbox(project.clone, process.env),
      proof: proofRun(project.clone, process.env, process.platform, portOf),
      places: () => project.places,
      secrets: secretsOf(process.env),
      moveTickets: true,
    }),
  };
}
