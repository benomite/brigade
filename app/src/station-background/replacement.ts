// L'app mise à jour remplace l'hôte qui tourne sur du vieux code (#4883, épique #4881). L'hôte (host.ts) survit aux mises à
// jour de l'app : un hôte lancé avant un correctif le garde, et sa station avec lui. À son ouverture, sur un Mac, l'app
// regarde l'hôte qui tient la station :
//
// - **Périmé**, il l'est quand sa version (`fond.json`) est plus ancienne que celle de l'app, ou inconnue (un hôte d'avant
//   cette version n'en écrit pas), ou quand son binaire, son script ou son répertoire de travail n'existent plus (la copie
//   de l'app qu'une mise à jour a retirée), ou quand la station qu'il tient dit une version plus ancienne (`en-service`).
// - **Identifié avant d'être arrêté** : le process est celui de cette station si sa ligne de commande joue `host.ts` sur ce
//   répertoire de station, ET si launchd dit que l'agent `brigade.station` le tient. Un process qu'on ne reconnaît pas n'est
//   jamais arrêté.
// - **Remplacé par launchd**, jamais tué à la main : le plist est réécrit, l'agent déchargé puis rechargé
//   (registration.ts). Seul le process de l'hôte est arrêté — `AbandonProcessGroup`, les agents restent sous leurs relais, et
//   la station qui repart collecte leurs résultats. La remise en service est attendue une minute.
// - **Un seul à la fois** : le verrou `remplacement.verrou` du répertoire de la station sérialise le remplacement et
//   l'inscription de deux apps ouvertes ensemble ; celui d'une app qui quitte au milieu est repris, son pid étant mort.
// - **Rien n'est démarré par lui** : sans hôte qui tourne (la station a été arrêtée par le chef, « Quit the station »), rien
//   n'est remplacé ni lancé.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readlinkSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { isOneMac } from "../platform.ts";
import { compareVersions } from "../station-process/supervisor.ts";
import { holdingOfTheStation } from "../workstation/station.ts";
import { readStateOfBackground } from "./background.ts";
import { LABEL, registerTheStationOfBackground, type Registration, type System } from "./registration.ts";

export const LOCK = "remplacement.verrou";
const IN_SERVICE = "en-service";
const HOST_SCRIPT = "station-background/host.ts";
// Un verrou plus vieux que cela n'est plus celui d'une app qui travaille, même si son pid vit.
const LOCK_MAX_MS = 5 * 60_000;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Prend le verrou du répertoire de la station : `wx`, ou celui d'un process mort (ou trop ancien), repris. `undefined` : tenu.
function takeTheLock(root: string): (() => void) | undefined {
  const file = join(root, LOCK);
  for (let trial = 0; trial < 3; trial++) {
    try {
      const fd = openSync(file, "wx");
      writeSync(fd, `${process.pid}\n`);
      closeSync(fd);
      return () => {
        try {
          if (Number.parseInt(readFileSync(file, "utf8"), 10) === process.pid) rmSync(file, { force: true });
        } catch {
          // Déjà rendu.
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    try {
      const holder = Number.parseInt(readFileSync(file, "utf8"), 10);
      const old = Date.now() - statSync(file).mtimeMs > LOCK_MAX_MS;
      if (Number.isInteger(holder) && holder > 0 && alive(holder) && !old) return undefined;
      rmSync(file, { force: true });
    } catch {
      // Rendu entre-temps : un nouvel essai.
    }
  }
  return undefined;
}

// Joue `work` sous le verrou, en attendant jusqu'à `waitMs` qu'une autre app le rende.
export async function underTheLock<T>(root: string, work: () => Promise<T>, waitMs = 90_000): Promise<T> {
  const end = Date.now() + waitMs;
  for (;;) {
    const release = takeTheLock(root);
    if (release !== undefined) {
      try {
        return await work();
      } finally {
        release();
      }
    }
    if (Date.now() >= end) throw new Error(`another app holds ${join(root, LOCK)}`);
    await sleep(100);
  }
}

export type Seen = { line: string; binary: string | undefined; script: string | undefined; cwd: string | undefined };

const readlink = (path: string): string | undefined => {
  try {
    return readlinkSync(path);
  } catch {
    return undefined;
  }
};

// Ce que le système dit d'un process : sa ligne de commande, son binaire, son script et son répertoire de travail. Rien quand
// il n'est plus là.
export function lookAtTheProcess(pid: number): Seen | undefined {
  try {
    if (existsSync(`/proc/${pid}/cmdline`)) {
      const argv = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter((a) => a !== "");
      return argv.length === 0 ? undefined : { line: argv.join(" "), binary: readlink(`/proc/${pid}/exe`), script: argv.find((a) => a.endsWith(HOST_SCRIPT)), cwd: readlink(`/proc/${pid}/cwd`) };
    }
    const out = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const line = out("ps", ["-o", "command=", "-p", String(pid)]).trim();
    if (line === "") return undefined;
    // `ps` ne sépare pas les arguments : le script de l'hôte est le chemin qui finit par `host.ts`, le binaire ce qui le précède.
    const end = line.indexOf(HOST_SCRIPT);
    const start = end < 0 ? -1 : line.lastIndexOf(" /", end) + 1;
    const lsof = out("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]).split("\n").find((l) => l.startsWith("n"));
    return { line, binary: start > 0 ? line.slice(0, start).trim() : undefined, script: start > 0 ? line.slice(start, end + HOST_SCRIPT.length) : undefined, cwd: lsof?.slice(1) };
  } catch {
    return undefined;
  }
}

const gone = (path: string | undefined) => path === undefined || path.endsWith(" (deleted)") || !existsSync(path);

export type Verdict = { quoi: "ignore"; motif: string } | { quoi: "recent" } | { quoi: "perime"; motifs: string[] };

// L'hôte `pid` est-il celui de cette station, et périmé ? `launchdPid` : le pid que launchd donne à l'agent.
export function judgeTheHost(o: { racine: string; pid: number; launchdPid: number | undefined; version: string; vu?: (pid: number) => Seen | undefined }): Verdict {
  const seen = (o.vu ?? lookAtTheProcess)(o.pid);
  if (seen === undefined) return { quoi: "ignore", motif: `process ${o.pid} cannot be looked at` };
  if (seen.script === undefined || !seen.line.includes(o.racine)) return { quoi: "ignore", motif: `process ${o.pid} does not run the host of ${o.racine}` };
  if (o.launchdPid !== o.pid) return { quoi: "ignore", motif: `launchd does not say that ${LABEL} holds process ${o.pid}` };
  const motifs: string[] = [];
  const said = readStateOfBackground(o.racine);
  const hostVersion = said !== null && said.pid === o.pid ? said.version : undefined;
  if (hostVersion === undefined) motifs.push("its version is unknown");
  else if (compareVersions(hostVersion, o.version) < 0) motifs.push(`it is ${hostVersion}, the app is ${o.version}`);
  if (gone(seen.binary)) motifs.push(`its binary ${seen.binary ?? "?"} no longer exists`);
  if (gone(seen.script)) motifs.push(`its script ${seen.script} no longer exists`);
  if (gone(seen.cwd)) motifs.push(`its working directory ${seen.cwd ?? "?"} no longer exists`);
  const kitchen = readKitchen(o.racine);
  if (kitchen !== undefined && /^\d/.test(kitchen) && compareVersions(kitchen, o.version) < 0) motifs.push(`its kitchen is ${kitchen}, the app is ${o.version}`);
  return motifs.length === 0 ? { quoi: "recent" } : { quoi: "perime", motifs };
}

function readKitchen(root: string): string | undefined {
  try {
    const { version } = JSON.parse(readFileSync(join(root, IN_SERVICE), "utf8")) as { version?: unknown };
    return typeof version === "string" ? version : undefined;
  } catch {
    return undefined;
  }
}

type Options = {
  system: System;
  // La version du runtime que cette app porte.
  version: string;
  dire: (line: string) => void;
  attenteMs?: number;
  // Pour les tests : ce que le système dit d'un process.
  vu?: (pid: number) => Seen | undefined;
};

const launchdPidOf = async (s: System): Promise<number | undefined> => {
  const printed = await s.executer("launchctl", ["print", `gui/${s.uid}/${LABEL}`]);
  return printed.code === 0 ? Number(/^\s*pid = (\d+)/m.exec(printed.sortie)?.[1]) || undefined : undefined;
};

// Ce que l'app fait de la station à son ouverture : sous le verrou, l'hôte périmé est remplacé, puis la station est inscrite.
// Deux apps ouvertes ensemble passent l'une après l'autre ; la seconde trouve un hôte à jour.
export async function openTheStation(o: Options): Promise<Registration> {
  return underTheLock(o.system.racine, async () => {
    await replaceTheOldHost(o);
    return registerTheStationOfBackground(o.system);
  });
}

// Remplace l'hôte périmé, s'il y en a un (sous le verrou de l'appelant) ; rend ce qui l'a empêché, ou rien. Ne lève pas.
export async function replaceTheOldHost(o: Options): Promise<string | undefined> {
  const { system: s, dire: tell } = o;
  if (!isOneMac(s.plateforme) || o.version === "unknown") return undefined;
  const root = s.racine;
  const waitMs = o.attenteMs ?? 60_000;
  try {
    {
      const pid = holdingOfTheStation(root);
      if (pid === undefined) return undefined;
      const verdict = judgeTheHost({ racine: root, pid, launchdPid: await launchdPidOf(s), version: o.version, ...(o.vu === undefined ? {} : { vu: o.vu }) });
      if (verdict.quoi === "ignore") {
        tell(`brigade: the background host (pid ${pid}) is left alone — ${verdict.motif}`);
        return undefined;
      }
      if (verdict.quoi === "recent") return undefined;
      tell(`brigade: the background host (pid ${pid}) is replaced through launchd — ${verdict.motifs.join("; ")}`);
      const registration: Registration = await registerTheStationOfBackground(s, true);
      if ("refus" in registration || registration.par !== "launchd") {
        const why = "refus" in registration ? registration.refus : `the agent is held by ${registration.par}`;
        tell(`brigade: the background host (pid ${pid}) is not replaced — ${why}`);
        return why;
      }
      const end = Date.now() + waitMs;
      for (;;) {
        const now = holdingOfTheStation(root);
        if (now !== undefined && now !== pid && judgeTheHost({ racine: root, pid: now, launchdPid: await launchdPidOf(s), version: o.version, ...(o.vu === undefined ? {} : { vu: o.vu }) }).quoi === "recent" && kitchenServes(root, o.version)) {
          tell(`brigade: the background host now runs at ${o.version} (pid ${now})`);
          return undefined;
        }
        if (Date.now() >= end) {
          const why = `the new host did not take over within ${Math.round(waitMs / 1000)} s`;
          tell(`brigade: ${why}`);
          return why;
        }
        await sleep(200);
      }
    }
  } catch (error) {
    const why = `the background host could not be replaced — ${error instanceof Error ? error.message : String(error)}`;
    tell(`brigade: ${why}`);
    return why;
  }
}

// La station du nouvel hôte s'est dite en service, sous un pid vivant, à la version de l'app.
function kitchenServes(root: string, version: string): boolean {
  try {
    const { version: said, pid } = JSON.parse(readFileSync(join(root, IN_SERVICE), "utf8")) as { version?: unknown; pid?: unknown };
    return typeof said === "string" && compareVersions(said, version) >= 0 && typeof pid === "number" && alive(pid);
  } catch {
    return false;
  }
}
