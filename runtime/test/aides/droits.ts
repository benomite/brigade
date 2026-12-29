// Ouvrir un fichier de secrets à d'autres que le compte du service, sur chaque
// plateforme : ce que le runtime doit refuser (`src/engine/codex/permissions.ts`).
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { play } from "../../src/engine/codex/permissions.ts";

export const EVERYONE = "S-1-1-0";
export const USERS = "S-1-5-32-545";

// `icacls`, l'outil de Windows : un regard sur les ACL qui ne passe pas par le
// runtime. Lève s'il échoue.
export function icacls(...args: string[]): string {
  const fait = spawnSync("icacls", args, { encoding: "utf8", windowsHide: true });
  if (fait.error) throw fait.error;
  if (fait.status !== 0) throw new Error(`icacls ${args.join(" ")} a rendu ${fait.status} : ${fait.stdout}${fait.stderr}`);
  return fait.stdout;
}

// Ouvre `fichier` en lecture à d'autres : au groupe et aux autres sous macOS et
// Linux (644), à `sid` sous Windows — Everyone, par défaut.
export function exposer(fichier: string, sid = EVERYONE): void {
  if (process.platform !== "win32") chmodSync(fichier, 0o644);
  else icacls(fichier, "/grant", `*${sid}:(R)`);
}

// Ce que le refus d'un fichier ouvert dit de faire, sur cette plateforme.
export const REMEDE = process.platform === "win32" ? /icacls ".+" \/reset`, puis `icacls ".+" \/inheritance:r \/grant:r \*S-1-[\d-]+:F/ : /chmod 600/;

const PROTEGER = `
$ErrorActionPreference = 'Stop'
$moi = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = New-Object System.Security.AccessControl.FileSecurity
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($moi, [System.Security.AccessControl.FileSystemRights]::FullControl, [System.Security.AccessControl.AccessControlType]::Allow)))
[System.IO.File]::SetAccessControl($env:BRIGADE_FICHIER_PROTEGE, $acl)
`;

// Ne laisse à `fichier` qu'une entrée : le compte du service, sans rien hériter
// de son dossier. Lève si Windows refuse.
function protegerSousWindows(fichier: string): void {
  play(PROTEGER, fichier);
}

// Les fichiers que ce process a déjà fermés : les réécrire garde leur ACL.
const fermes = new Set<string>();

// Écrit un fichier que seul le compte du service lit. Sous macOS et Linux, créé
// en 600. Sous Windows, fermé avant d'y écrire quoi que ce soit : créé vide s'il
// n'existe pas, puis réduit au compte du service — une fois par process, ses
// réécritures gardant son ACL. Lève s'il ne se ferme pas : rien n'est écrit dans
// un fichier que d'autres liraient.
export function ecrireSecret(fichier: string, contenu: string): void {
  if (process.platform !== "win32") return writeFileSync(fichier, contenu, { mode: 0o600 });
  const chemin = resolve(fichier);
  if (!fermes.has(chemin) || !existsSync(chemin)) {
    if (!existsSync(chemin)) writeFileSync(chemin, "");
    protegerSousWindows(chemin);
    fermes.add(chemin);
  }
  writeFileSync(chemin, contenu);
}
