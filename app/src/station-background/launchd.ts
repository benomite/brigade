// Ce que l'hôte sait de launchd (#4972) : le gère-t-il, et sinon, lui passer la station. Un hôte lancé par launchd (l'agent
// `brigade.station`) sort avec un code d'échec quand son `node` ou son runtime a disparu, et launchd le relance. Un hôte
// que launchd ne tient pas (lancé par l'app, ou resté d'avant le chargement de l'agent) ne serait relancé par personne.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { holdingOfTheStation, renderTheStation } from "../workstation/station.ts";
import { LABEL, LAUNCHD_WAIT_MS, bootstrapped, removed, type System } from "./registration.ts";

export type Launchctl = (args: readonly string[]) => Promise<{ code: number | null; sortie: string }>;

export const runLaunchctl: Launchctl = (args) =>
  new Promise((resolve) => {
    execFile("launchctl", [...args], { encoding: "utf8" }, (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : null, sortie: `${stdout}${stderr}` });
    });
  });

const pidOfTheAgent = (printed: { code: number | null; sortie: string }): number | undefined =>
  printed.code === 0 ? Number(/^\s*pid = (\d+)/m.exec(printed.sortie)?.[1]) || undefined : undefined;

// Le process `pid` est-il celui que l'agent `brigade.station` de launchd tient ? « no-launchd » : launchctl n'existe pas ici
// (Linux, Windows) — rien n'y gère l'hôte, et il n'a rien à qui passer la main.
export async function launchdOf(run: Launchctl, uid: number, pid: number): Promise<"managed" | "unmanaged" | "no-launchd"> {
  const printed = await run(["print", `gui/${uid}/${LABEL}`]);
  if (printed.code === null) return "no-launchd";
  return pidOfTheAgent(printed) === pid ? "managed" : "unmanaged";
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Un hôte que launchd ne tient pas et qui ne peut plus tourner passe la station à un hôte tenu : sa station est arrêtée et la
// marque rendue (le nouvel hôte ne cuisine pas tant que l'ancien la tient), l'agent est (re)chargé depuis son plist, puis il
// vérifie que l'hôte tourne et tient la station. Rend ce qui l'a empêché, ou rien : l'hôte part alors.
export async function handOverToLaunchd(o: { run: Launchctl; uid: number; plist: string; pid: number; root: string; stop: () => Promise<void>; waitMs: number }): Promise<string | undefined> {
  const domain = `gui/${o.uid}`;
  const target = `${domain}/${LABEL}`;
  const system = { executer: (_: string, args: readonly string[]) => o.run(args) } as unknown as System;
  if (!existsSync(o.plist)) return `the definition of the agent ${o.plist} does not exist`;
  await o.stop();
  renderTheStation(o.root, o.pid);
  if ((await o.run(["print", target])).code === 0) {
    const unloaded = await o.run(["bootout", target]);
    if (unloaded.code !== 0) return `launchd did not unload the agent ${target} (${unloaded.code === null ? "launchctl could not be run" : `exit code ${unloaded.code}`}): ${unloaded.sortie.trim()}`;
    // `bootout` rend la main avant que launchd ait retiré le service : `bootstrap` y est refusé (code 5) tant qu'il y est.
    if (!(await removed(system, target))) return `launchd did not remove the agent ${target} within ${LAUNCHD_WAIT_MS / 1000} s`;
  }
  const loaded = await bootstrapped(system, domain, o.plist);
  if (loaded !== undefined) return `launchd refused the agent ${o.plist} (${loaded.code === null ? "launchctl could not be run" : `exit code ${loaded.code}`}): ${loaded.sortie.trim()}`;
  const end = Date.now() + o.waitMs;
  while (Date.now() < end) {
    const pid = pidOfTheAgent(await o.run(["print", target]));
    if (pid !== undefined && pid !== o.pid && alive(pid) && holdingOfTheStation(o.root) === pid) return undefined;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return `the host launchd started did not take the station within ${Math.round(o.waitMs / 1000)} s`;
}
