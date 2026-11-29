// L'app mise à jour remplace l'hôte qui tourne sur du vieux code (#4883, #4884, épique #4881). L'hôte (host.ts) survit aux
// mises à jour de l'app : un hôte lancé avant un correctif le garde, et sa station avec lui. À son ouverture, sur un Mac, sous
// Windows et sous Linux, l'app regarde l'hôte qui tient la station :
//
// - **Périmé**, il l'est quand sa version (`fond.json`) est plus ancienne que celle de l'app, ou inconnue (un hôte d'avant
//   cette version n'en écrit pas), ou quand son binaire, son script ou son répertoire de travail n'existent plus (la copie
//   de l'app qu'une mise à jour a retirée), ou quand la station qu'il tient dit une version plus ancienne (`en-service`).
// - **Identifié avant d'être arrêté** : le process est celui de cette station si sa ligne de commande joue `host.ts` sur ce
//   répertoire de station, ET si ce qui le tient le dit : sur un Mac launchd (l'agent `brigade.station`), ailleurs la marque
//   `app.pid` de la station, et sous Linux le process est à l'utilisateur de l'app. Un process qu'on ne reconnaît pas n'est
//   jamais arrêté.
// - **Remplacé par ce qui le tient** : sur un Mac par launchd — le plist est réécrit, l'agent déchargé puis rechargé
//   (registration.ts), `AbandonProcessGroup` ; sous Linux et sous Windows, où l'hôte n'a pas de gestionnaire de services
//   (l'app le lance détaché, la valeur `Run` de Windows ne joue qu'à l'ouverture de session), par l'arrêt que « Quit the
//   station » demande — SIGTERM sous Linux, `taskkill` de l'hôte puis de sa cuisine sous Windows —, puis par le lanceur de
//   l'app (background.ts), du paquet installé. Seul l'hôte (et sa cuisine) s'arrête : les agents restent sous leurs relais,
//   et la station qui repart collecte leurs résultats. La remise en service est attendue une minute.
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

// `cwd` : `null` quand le système ne le dit pas (Windows) — il n'est alors pas jugé.
export type Seen = { line: string; binary: string | undefined; script: string | undefined; cwd: string | undefined | null };

const readlink = (path: string): string | undefined => {
  try {
    return readlinkSync(path);
  } catch {
    return undefined;
  }
};

// Ce que le système dit d'un process : sa ligne de commande, son binaire, son script et son répertoire de travail. Rien quand
// il n'est plus là.
export function lookAtTheProcess(pid: number, platform: NodeJS.Platform = process.platform): Seen | undefined {
  try {
    if (platform === "win32") {
      const json = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Get-CimInstance Win32_Process -Filter "ProcessId=${Math.trunc(pid)}" | Select-Object CommandLine, ExecutablePath | ConvertTo-Json`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const { CommandLine: line, ExecutablePath: binary } = JSON.parse(json) as { CommandLine?: string; ExecutablePath?: string };
      if (typeof line !== "string" || line === "") return undefined;
      const end = line.indexOf(HOST_SCRIPT.replaceAll("/", "\\"));
      const start = end < 0 ? -1 : Math.max(line.lastIndexOf(" ", end), line.lastIndexOf('"', end)) + 1;
      return { line, binary, script: start > 0 ? line.slice(start, end + HOST_SCRIPT.length) : undefined, cwd: null };
    }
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

const gone = (path: string | undefined | null) => path !== null && (path === undefined || path.endsWith(" (deleted)") || !existsSync(path));

export type Verdict = { quoi: "ignore"; motif: string } | { quoi: "recent" } | { quoi: "perime"; motifs: string[] };

// L'hôte `pid` est-il celui de cette station, et périmé ? `launchdPid` : le pid que ce qui tient l'hôte lui donne — celui de
// l'agent pour launchd, ailleurs celui de la marque de la station ; `holder` dit qui.
export function judgeTheHost(o: { racine: string; pid: number; launchdPid: number | undefined; holder?: string; version: string; vu?: (pid: number) => Seen | undefined }): Verdict {
  const seen = (o.vu ?? lookAtTheProcess)(o.pid);
  if (seen === undefined) return { quoi: "ignore", motif: `process ${o.pid} cannot be looked at` };
  if (seen.script === undefined || !seen.line.includes(o.racine)) return { quoi: "ignore", motif: `process ${o.pid} does not run the host of ${o.racine}` };
  if (o.launchdPid !== o.pid) return { quoi: "ignore", motif: o.holder === undefined ? `launchd does not say that ${LABEL} holds process ${o.pid}` : `${o.holder} does not say that it holds process ${o.pid}` };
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
  // Sous Linux et Windows : lance l'hôte de l'app installée (background.ts), une fois l'ancien arrêté.
  lancer?: () => void | Promise<void>;
  attenteMs?: number;
  // Pour les tests : ce que le système dit d'un process.
  vu?: (pid: number) => Seen | undefined;
};

// Sous Linux et Windows, l'hôte n'a pas de gestionnaire de services : l'app le lance. Ailleurs (un téléphone), il n'y a pas
// d'hôte, et rien n'y est remplacé.
const hasAHost = (platform: NodeJS.Platform) => isOneMac(platform) || platform === "linux" || platform === "win32";

const launchdPidOf = async (s: System): Promise<number | undefined> => {
  const printed = await s.executer("launchctl", ["print", `gui/${s.uid}/${LABEL}`]);
  return printed.code === 0 ? Number(/^\s*pid = (\d+)/m.exec(printed.sortie)?.[1]) || undefined : undefined;
};

// Ce qui dit tenir l'hôte `pid`, et son pid : sur un Mac, launchd ; ailleurs la marque de la station, et sous Linux un process
// qui est à l'utilisateur de l'app.
async function holderOf(s: System, pid: number): Promise<{ pid: number | undefined; holder?: string }> {
  if (isOneMac(s.plateforme)) return { pid: await launchdPidOf(s) };
  let owned = true;
  if (s.plateforme === "linux") {
    try {
      owned = statSync(`/proc/${pid}`).uid === process.getuid?.();
    } catch {
      owned = false;
    }
  }
  return { pid: owned && holdingOfTheStation(s.racine) === pid ? pid : undefined, holder: "the station mark of the user" };
}

// Ce que l'app fait de la station à son ouverture : sous le verrou, l'hôte périmé est remplacé, puis la station est inscrite.
// Deux apps ouvertes ensemble passent l'une après l'autre ; la seconde trouve un hôte à jour.
export async function openTheStation(o: Options): Promise<Registration> {
  return underTheLock(o.system.racine, async () => {
    await replaceTheOldHost(o);
    return registerTheStationOfBackground(o.system);
  });
}

// Arrête l'hôte `pid` comme « Quit the station » le demande : SIGTERM sous Linux, où l'hôte arrête sa cuisine ; sous Windows,
// qui n'a pas de signal, `taskkill` de l'hôte puis de sa cuisine — celle dont il est le parent. Les agents sous leurs relais
// ne sont jamais visés. Rend ce qui l'a empêché, ou rien.
async function stopTheHost(s: System, pid: number): Promise<string | undefined> {
  if (s.plateforme === "win32") {
    let kitchen: number | undefined;
    try {
      const said = Number((JSON.parse(readFileSync(join(s.racine, IN_SERVICE), "utf8")) as { pid?: unknown }).pid);
      const parent = await s.executer("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter "ProcessId=${Math.trunc(said)}").ParentProcessId`]);
      if (Number.isInteger(said) && said > 0 && Number.parseInt(parent.sortie, 10) === pid) kitchen = said;
    } catch {
      // Pas de cuisine reconnue : l'hôte seul est arrêté.
    }
    const stopped = await s.executer("taskkill", ["/PID", String(pid), "/F"]);
    if (stopped.code !== 0 && alive(pid)) return `the host (pid ${pid}) could not be stopped (exit code ${stopped.code})`;
    if (kitchen !== undefined) await s.executer("taskkill", ["/PID", String(kitchen), "/F"]);
    return undefined;
  }
  process.kill(pid, "SIGTERM");
  const end = Date.now() + 30_000;
  while (alive(pid)) {
    if (Date.now() >= end) return `the host (pid ${pid}) did not stop within 30 s`;
    await sleep(100);
  }
  return undefined;
}

// Remplace l'hôte périmé, s'il y en a un (sous le verrou de l'appelant) ; rend ce qui l'a empêché, ou rien. Ne lève pas.
export async function replaceTheOldHost(o: Options): Promise<string | undefined> {
  const { system: s, dire: tell } = o;
  if (!hasAHost(s.plateforme) || o.version === "unknown") return undefined;
  const root = s.racine;
  const waitMs = o.attenteMs ?? 60_000;
  const mac = isOneMac(s.plateforme);
  const judge = async (pid: number) => {
    const held = await holderOf(s, pid);
    return judgeTheHost({ racine: root, pid, launchdPid: held.pid, ...(held.holder === undefined ? {} : { holder: held.holder }), version: o.version, ...(o.vu === undefined ? {} : { vu: o.vu }) });
  };
  try {
    const pid = holdingOfTheStation(root);
    if (pid === undefined) return undefined;
    const verdict = await judge(pid);
    if (verdict.quoi === "ignore") {
      tell(`brigade: the background host (pid ${pid}) is left alone — ${verdict.motif}`);
      return undefined;
    }
    if (verdict.quoi === "recent") return undefined;
    tell(`brigade: the background host (pid ${pid}) is replaced through ${mac ? "launchd" : "the app's own launcher"} — ${verdict.motifs.join("; ")}`);
    if (mac) {
      const registration: Registration = await registerTheStationOfBackground(s, true);
      if ("refus" in registration || registration.par !== "launchd") {
        const why = "refus" in registration ? registration.refus : `the agent is held by ${registration.par}`;
        tell(`brigade: the background host (pid ${pid}) is not replaced — ${why}`);
        return why;
      }
    } else {
      if (o.lancer === undefined) return "the app has no way to launch the host";
      const why = await stopTheHost(s, pid);
      if (why !== undefined) {
        tell(`brigade: the background host (pid ${pid}) is not replaced — ${why}`);
        return why;
      }
      await o.lancer();
    }
    const end = Date.now() + waitMs;
    for (;;) {
      const now = holdingOfTheStation(root);
      if (now !== undefined && now !== pid && (await judge(now)).quoi === "recent" && kitchenServes(root, o.version)) {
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
