import { execFile } from "../shared/index.ts";

export type OptionsArbre = {
  depuis?: number;
  plateforme?: NodeJS.Platform;
};

export type Processus = { pid: number; parent: number; ne: number };

const MARGE_MS = 1000;
const TOURS = 5;

export const POWERSHELL = "powershell.exe";
export const SCRIPT_DE_LA_TABLE =
  "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }) }";
const ARGS_DE_LA_TABLE = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(SCRIPT_DE_LA_TABLE, "utf16le").toString("base64")];
const OPTIONS_DE_LA_TABLE = { encoding: "utf8" as const, windowsHide: true, timeout: 60_000, maxBuffer: 16 << 20 };

export function lireTable(texte: string): Processus[] {
  const table: Processus[] = [];
  for (const ligne of texte.split(/\r?\n/)) {
    const lu = /^(\d+) (\d+) (\d+)$/.exec(ligne.trim());
    if (lu) table.push({ pid: Number(lu[1]), parent: Number(lu[2]), ne: Number(lu[3]) });
  }
  return table;
}

export function arbreDe(table: Processus[], racine: number, depuis?: number, soi = process.pid): number[] {
  const borne = depuis === undefined ? null : depuis - MARGE_MS;
  const parPid = new Map(table.map((p) => [p.pid, p]));
  const tete = parPid.get(racine);
  if (tete && borne !== null && tete.ne < borne) return [];
  const arbre = new Set([racine]);
  for (let ajoutes = 1; ajoutes > 0; ) {
    ajoutes = 0;
    for (const p of table) {
      if (arbre.has(p.pid) || !arbre.has(p.parent) || p.pid === soi) continue;
      if (borne !== null && p.ne < borne) continue;
      const parent = parPid.get(p.parent);
      if (parent && p.ne < parent.ne) continue;
      arbre.add(p.pid);
      ajoutes += 1;
    }
  }
  return [...arbre].filter((pid) => parPid.has(pid));
}

type Lecture = string | "ratee" | "perdue";

function unTour(lecture: Lecture, racine: number, depuis: number | undefined, premier: boolean): boolean {
  if (lecture === "ratee" || lecture === "perdue") {
    if (premier) tuer(racine);
    return lecture === "ratee";
  }
  const vivants = arbreDe(lireTable(lecture), racine, depuis);
  for (const pid of vivants) tuer(pid);
  return vivants.length > 0;
}

function tuer(pid: number): void {
  try { process.kill(pid, "SIGKILL"); } catch {}
}

type ErreurDeLecture = { code?: string | number | null; killed?: boolean; signal?: NodeJS.Signals | string | null; stdout?: unknown };

function lecture(erreur: ErreurDeLecture | null, sortie: unknown): Lecture {
  const texte = typeof sortie === "string" ? sortie : Buffer.isBuffer(sortie) ? sortie.toString("utf8") : "";
  if (!erreur || lireTable(texte).length > 0) return texte;
  if (erreur.code === "ENOENT" || erreur.code === "ETIMEDOUT" || erreur.killed || erreur.signal) return "perdue";
  return "ratee";
}

const lireLaTable = (): Promise<Lecture> => new Promise((rendre) => execFile(POWERSHELL, ARGS_DE_LA_TABLE, OPTIONS_DE_LA_TABLE, (erreur, sortie) => rendre(lecture(erreur, sortie))));

function signalerLeGroupe(pid: number, signal: NodeJS.Signals): void {
  try { process.kill(-pid, signal); } catch {}
}

export async function signalerLArbre(pid: number, signal: NodeJS.Signals, options: OptionsArbre = {}): Promise<void> {
  if (!(Number.isSafeInteger(pid) && pid > 0)) return;
  if ((options.plateforme ?? process.platform) !== "win32") return signalerLeGroupe(pid, signal);
  for (let tour = 0; tour < TOURS; tour++) {
    if (!unTour(await lireLaTable(), pid, options.depuis, tour === 0)) return;
  }
}
