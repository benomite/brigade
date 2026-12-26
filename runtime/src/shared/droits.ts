import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "./sans-invite.ts";

export type Regle = { sid: string; autorise: boolean; droits: number; heritageSeul: boolean };
export type Acl = { compte: string; proprietaire: string; daclNulle: boolean; regles: Regle[] };

const SYSTEM = "S-1-5-18";
const ADMINISTRATORS = "S-1-5-32-544";
const OWNER_RIGHTS = "S-1-3-4";

const CONNUS: Record<string, string> = {
  "S-1-1-0": "Everyone", "S-1-2-0": "Local", "S-1-3-0": "Creator Owner", "S-1-3-1": "Creator Group", "S-1-3-4": "Owner Rights",
  "S-1-5-2": "Network", "S-1-5-4": "Interactive", "S-1-5-6": "Service", "S-1-5-7": "Anonymous Logon", "S-1-5-11": "Authenticated Users",
  "S-1-5-19": "Local Service", "S-1-5-20": "Network Service", "S-1-5-32-544": "Administrators", "S-1-5-32-545": "Users",
  "S-1-5-32-546": "Guests", "S-1-5-32-547": "Power Users", "S-1-5-32-555": "Remote Desktop Users",
};
const nommer = (sid: string) => (CONNUS[sid] ? `${CONNUS[sid]} (${sid})` : sid);
const proprietaireEtranger = (acl: Acl) => ![acl.compte, SYSTEM, ADMINISTRATORS].includes(acl.proprietaire);

export function ouvertsParLAcl(acl: Acl): string[] {
  if (acl.daclNulle) return ["Everyone (S-1-1-0), le fichier n'ayant aucune ACL"];
  const permis = (sid: string) => sid === acl.compte || sid === SYSTEM || (sid === OWNER_RIGHTS && acl.proprietaire === acl.compte);
  const ouverts = new Set<string>();
  for (const regle of acl.regles) if (regle.autorise && !regle.heritageSeul && regle.droits !== 0 && !permis(regle.sid)) ouverts.add(nommer(regle.sid));
  if (proprietaireEtranger(acl)) ouverts.add(`${nommer(acl.proprietaire)}, son propriétaire`);
  return [...ouverts];
}

export function remedeWindows(fichier: string, acl: Acl): string[][] {
  const etapes = [[fichier, "/reset"], [fichier, "/inheritance:r", "/grant:r", `*${acl.compte}:F`]];
  return proprietaireEtranger(acl) ? [[fichier, "/setowner", `*${acl.compte}`], ...etapes] : etapes;
}

const commande = (etape: string[]) => `\`icacls ${etape.map((mot, rang) => (rang === 0 ? `"${mot}"` : mot)).join(" ")}\``;

export function defautDeLAcl(fichier: string, acl: Acl, quoi: string): string | null {
  const ouverts = ouvertsParLAcl(acl);
  return ouverts.length === 0 ? null : `est lisible par d'autres que le compte du service (${ouverts.join(", ")}) — ${quoi} : ${remedeWindows(fichier, acl).map(commande).join(", puis ")}`;
}

const powershell = () => join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
export function play(script: string, fichier: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env, BRIGADE_FICHIER_PROTEGE: fichier };
  for (const nom of Object.keys(env)) if (nom.toUpperCase() === "PSMODULEPATH") delete env[nom];
  const fait = spawnSync(powershell(), ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { env, encoding: "utf8", windowsHide: true, timeout: 120_000 });
  if (fait.error) throw fait.error;
  if (fait.status !== 0) {
    const dit = `${fait.stderr ?? ""}\n${fait.stdout ?? ""}`.split(/\r?\n/).find((ligne) => ligne.trim() !== "" && !ligne.startsWith("#< CLIXML"));
    throw new Error(`PowerShell a rendu ${fait.status ?? fait.signal}${dit ? ` — ${dit.trim()}` : ""}`);
  }
  return fait.stdout;
}

const LIRE = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$sid = [System.Security.Principal.SecurityIdentifier]
$acl = [System.IO.File]::GetAccessControl($env:BRIGADE_FICHIER_PROTEGE)
$regles = @($acl.GetAccessRules($true, $true, $sid) | ForEach-Object {
  @{ sid = $_.IdentityReference.Value; autorise = ($_.AccessControlType -eq 'Allow'); droits = [int]$_.FileSystemRights; heritageSeul = (([int]$_.PropagationFlags -band 2) -ne 0) }
})
$proprietaire = $acl.GetOwner($sid)
$nom = $null
if ($proprietaire) { $nom = $proprietaire.Value }
$sddl = $acl.GetSecurityDescriptorSddlForm('Access')
[Console]::Out.Write((ConvertTo-Json -Compress -Depth 4 @{
  compte = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  proprietaire = $nom
  daclNulle = (($sddl -notmatch 'D:') -or ($sddl -match 'D:[A-Z]*NO_ACCESS_CONTROL'))
  regles = $regles
}))
`;

export function lireAcl(fichier: string): Acl {
  const lu = JSON.parse(play(LIRE, fichier)) as { compte?: unknown; proprietaire?: unknown; daclNulle?: unknown; regles?: unknown };
  if (typeof lu.compte !== "string" || typeof lu.proprietaire !== "string" || typeof lu.daclNulle !== "boolean") throw new Error("PowerShell n'a rendu ni le compte, ni le propriétaire du fichier");
  const regles = (lu.regles === null || lu.regles === undefined ? [] : Array.isArray(lu.regles) ? lu.regles : [lu.regles]) as Regle[];
  return { compte: lu.compte, proprietaire: lu.proprietaire, daclNulle: lu.daclNulle, regles };
}

export function ouvertADAutres(fichier: string, quoi: string): string | null {
  if (process.platform !== "win32") {
    return (statSync(fichier).mode & 0o077) === 0 ? null : `est lisible par d'autres que le compte du service — ${quoi} : chmod 600`;
  }
  try {
    return defautDeLAcl(fichier, lireAcl(fichier), quoi);
  } catch (erreur) {
    return `ne dit pas qui d'autre peut le lire (${erreur instanceof Error ? erreur.message : String(erreur)}) — ${quoi} : il n'est lu qu'au seul compte du service`;
  }
}

const PROTEGER = `
$ErrorActionPreference = 'Stop'
$moi = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = New-Object System.Security.AccessControl.FileSecurity
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($moi, [System.Security.AccessControl.FileSystemRights]::FullControl, [System.Security.AccessControl.AccessControlType]::Allow)))
[System.IO.File]::SetAccessControl($env:BRIGADE_FICHIER_PROTEGE, $acl)
`;

const fermes = new Set<string>();

export function writeSecret(fichier: string, contenu: string): void {
  if (process.platform !== "win32") return writeFileSync(fichier, contenu, { mode: 0o600 });
  const chemin = resolve(fichier);
  if (!fermes.has(chemin) || !existsSync(chemin)) {
    if (!existsSync(chemin)) writeFileSync(chemin, "");
    play(PROTEGER, chemin);
    fermes.add(chemin);
  }
  writeFileSync(chemin, contenu);
}
