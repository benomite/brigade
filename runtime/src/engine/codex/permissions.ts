import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "../../shared/index.ts";

export type AclRule = { sid: string; autorise: boolean; droits: number; heritageSeul: boolean };
export type Acl = { compte: string; proprietaire: string; daclNulle: boolean; regles: AclRule[] };

const SYSTEM = "S-1-5-18";
const ADMINISTRATORS = "S-1-5-32-544";
const OWNER_RIGHTS = "S-1-3-4";

const KNOWN: Record<string, string> = {
  "S-1-1-0": "Everyone", "S-1-2-0": "Local", "S-1-3-0": "Creator Owner", "S-1-3-1": "Creator Group", "S-1-3-4": "Owner Rights",
  "S-1-5-2": "Network", "S-1-5-4": "Interactive", "S-1-5-6": "Service", "S-1-5-7": "Anonymous Logon", "S-1-5-11": "Authenticated Users",
  "S-1-5-19": "Local Service", "S-1-5-20": "Network Service", "S-1-5-32-544": "Administrators", "S-1-5-32-545": "Users",
  "S-1-5-32-546": "Guests", "S-1-5-32-547": "Power Users", "S-1-5-32-555": "Remote Desktop Users",
};
const name = (sid: string) => (KNOWN[sid] ? `${KNOWN[sid]} (${sid})` : sid);
const foreignOwner = (acl: Acl) => ![acl.compte, SYSTEM, ADMINISTRATORS].includes(acl.proprietaire);

export function openedByAcl(acl: Acl): string[] {
  if (acl.daclNulle) return ["Everyone (S-1-1-0), le fichier n'ayant aucune ACL"];
  const allowed = (sid: string) => sid === acl.compte || sid === SYSTEM || (sid === OWNER_RIGHTS && acl.proprietaire === acl.compte);
  const opened = new Set<string>();
  for (const rule of acl.regles) if (rule.autorise && !rule.heritageSeul && rule.droits !== 0 && !allowed(rule.sid)) opened.add(name(rule.sid));
  if (foreignOwner(acl)) opened.add(`${name(acl.proprietaire)}, son propriétaire`);
  return [...opened];
}

export function windowsRemedy(file: string, acl: Acl): string[][] {
  const steps = [[file, "/reset"], [file, "/inheritance:r", "/grant:r", `*${acl.compte}:F`]];
  return foreignOwner(acl) ? [[file, "/setowner", `*${acl.compte}`], ...steps] : steps;
}

const command = (step: string[]) => `\`icacls ${step.map((word, rank) => (rank === 0 ? `"${word}"` : word)).join(" ")}\``;

export function aclDefault(file: string, acl: Acl, what: string): string | null {
  const opened = openedByAcl(acl);
  return opened.length === 0 ? null : `est lisible par d'autres que le compte du service (${opened.join(", ")}) — ${what} : ${windowsRemedy(file, acl).map(command).join(", puis ")}`;
}

const powershell = () => join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
export function play(script: string, file: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env, BRIGADE_FICHIER_PROTEGE: file };
  for (const variable of Object.keys(env)) if (variable.toUpperCase() === "PSMODULEPATH") delete env[variable];
  const done = spawnSync(powershell(), ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { env, encoding: "utf8", windowsHide: true, timeout: 120_000 });
  if (done.error) throw done.error;
  if (done.status !== 0) {
    const said = `${done.stderr ?? ""}\n${done.stdout ?? ""}`.split(/\r?\n/).find((line) => line.trim() !== "" && !line.startsWith("#< CLIXML"));
    throw new Error(`PowerShell a rendu ${done.status ?? done.signal}${said ? ` — ${said.trim()}` : ""}`);
  }
  return done.stdout;
}

const READ = `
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

export function readAcl(file: string): Acl {
  const readOne = JSON.parse(play(READ, file)) as { compte?: unknown; proprietaire?: unknown; daclNulle?: unknown; regles?: unknown };
  if (typeof readOne.compte !== "string" || typeof readOne.proprietaire !== "string" || typeof readOne.daclNulle !== "boolean") throw new Error("PowerShell n'a rendu ni le compte, ni le propriétaire du fichier");
  const rules = (readOne.regles === null || readOne.regles === undefined ? [] : Array.isArray(readOne.regles) ? readOne.regles : [readOne.regles]) as AclRule[];
  return { compte: readOne.compte, proprietaire: readOne.proprietaire, daclNulle: readOne.daclNulle, regles: rules };
}

export function openToOthers(file: string, what: string): string | null {
  if (process.platform !== "win32") {
    return (statSync(file).mode & 0o077) === 0 ? null : `est lisible par d'autres que le compte du service — ${what} : chmod 600`;
  }
  try {
    return aclDefault(file, readAcl(file), what);
  } catch (error) {
    return `ne dit pas qui d'autre peut le lire (${error instanceof Error ? error.message : String(error)}) — ${what} : il n'est lu qu'au seul compte du service`;
  }
}

const PROTECT_SCRIPT = `
$ErrorActionPreference = 'Stop'
$moi = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = New-Object System.Security.AccessControl.FileSecurity
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($moi, [System.Security.AccessControl.FileSystemRights]::FullControl, [System.Security.AccessControl.AccessControlType]::Allow)))
[System.IO.File]::SetAccessControl($env:BRIGADE_FICHIER_PROTEGE, $acl)
`;

const closed = new Set<string>();

export function writeSecret(file: string, content: string): void {
  if (process.platform !== "win32") return writeFileSync(file, content, { mode: 0o600 });
  const path = resolve(file);
  if (!closed.has(path) || !existsSync(path)) {
    if (!existsSync(path)) writeFileSync(path, "");
    play(PROTECT_SCRIPT, path);
    closed.add(path);
  }
  writeFileSync(path, content);
}
