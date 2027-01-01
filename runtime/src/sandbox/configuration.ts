import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import type { HostRule } from "./network.ts";
import { SANDBOX_DECLARATION, RefusedDeclaration, type SandboxDeclaration } from "./declaration.ts";
import { installRights } from "./installation.ts";
import { networkEntries, type ServiceLocal } from "./local-services.ts";

export const FORBIDDEN_READS = [
  ".ssh",
  ".gnupg",
  "Library/Keychains",
  ".config/gh",
  ".git-credentials",
  ".netrc",
  ".aws",
  ".azure",
  ".config/gcloud",
  ".kube",
  ".docker",
  ".terraform.d",
  ".config/op",
  ".claude/.credentials.json",
  ".codex",
  ".config/brigade",
];

export type Cook = { worktree: string; caches: string[]; hotes: HostRule[]; home: string; prod?: string[]; lit?: string[]; brigade?: boolean; services?: ServiceLocal[]; declaration?: SandboxDeclaration; etat?: string; lecture?: boolean; exports?: string };

export type Settings = {
  env: { npm_config_manage_package_manager_versions: "false"; CLAUDE_ENV_FILE?: string };
  sandbox: {
    enabled: true;
    failIfUnavailable: true;
    allowUnsandboxedCommands: false;
    autoAllowBashIfSandboxed: true;
    excludedCommands: [];
    enableWeakerNestedSandbox: false;
    enableWeakerNetworkIsolation: false;
    filesystem: { allowWrite: string[]; denyWrite: string[]; denyRead: string[] };
    network: { allowedDomains: string[]; strictAllowlist: true; allowLocalBinding: true; allowAllUnixSockets: false };
  };
  hooks: { PreToolUse: ReturnType<typeof hookBash>; PermissionRequest?: ReturnType<typeof hookBrigade> };
  permissions: { allow: string[]; deny: string[]; disableBypassPermissionsMode: "disable" };
};

export type SandboxConfig = { modeDePermission: "dontAsk" | "default"; reglages: Settings };

export class InvalidSandbox extends Error {}

const OUTSIDE_PATH = /[*?[\]{}()\\\0-\x1f]/;

function path(raw: string, home: string, what: string): string {
  const unfolded = raw === "~" ? home : raw.startsWith("~/") ? posix.join(home, raw.slice(2)) : raw;
  if (!posix.isAbsolute(unfolded)) throw new InvalidSandbox(`${what} (« ${raw} ») : un chemin absolu est attendu`);
  if (OUTSIDE_PATH.test(unfolded)) throw new InvalidSandbox(`${what} (« ${raw} ») : un chemin ne porte ni motif (* ? [ ] { }), ni parenthèse, ni antislash`);
  const net = posix.normalize(unfolded).replace(/\/+$/, "");
  return net === "" ? "/" : net;
}

const under = (parent: string, child: string) => parent === "/" || child === parent || child.startsWith(`${parent}/`);

const unique = (values: string[]) => [...new Set(values)];

const BRIGADE_STATE = [".claude"];

const SECRET = /credential|token|secret/i;

function declaredWriting(entry: string, cook: { worktree: string; home: string; interdits: string[]; etat: string | undefined }): string {
  const { worktree, home } = cook;
  const refusal = (limit: string) => new RefusedDeclaration(`\`${SANDBOX_DECLARATION}\`, ecriture « ${entry} » : ${limit} — la déclaration est refusée en entier`);
  const relative = entry !== "~" && !entry.startsWith("~/") && !posix.isAbsolute(entry);
  let place: string;
  try {
    place = path(relative ? posix.join(worktree, entry) : entry, home, "dossier déclaré");
  } catch (error) {
    throw refusal(error instanceof Error ? error.message : String(error));
  }
  if (relative && !under(worktree, place)) throw refusal(`un chemin relatif reste sous le worktree (${worktree}), il n'en sort pas par « .. »`);
  if (SECRET.test(place.slice(under(worktree, place) ? worktree.length : 0))) throw refusal("un dossier déclaré ne porte pas d'identifiants ni de jetons (credential, token, secret)");
  if (under(worktree, place)) return place;
  if (place === "/") throw refusal("un cook n'écrit jamais à la racine du système de fichiers");
  if (under(place, home)) throw refusal(`un cook n'écrit ni dans le compte entier (${home}), ni au-dessus`);
  const protectedPaths = [...cook.interdits, ...BRIGADE_STATE.map((relative) => posix.join(home, relative)), ...(cook.etat === undefined ? [] : [path(cook.etat, home, "état du runtime")])];
  const key = protectedPaths.find((protege) => under(protege, place) || under(place, protege));
  if (key !== undefined) throw refusal(`un dossier déclaré n'est ni ne contient les secrets du chef ou l'état de Brigade (${key})`);
  return place;
}

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

function domains(rule: HostRule): string[] {
  if (!HOST.test(rule.hote)) throw new InvalidSandbox(`hôte de la liste réseau (« ${rule.hote} ») : un nom d'hôte est attendu`);
  if (rule.port !== null && !(Number.isSafeInteger(rule.port) && rule.port >= 1 && rule.port <= 65535)) throw new InvalidSandbox(`hôte ${rule.hote} : le port ${rule.port} n'existe pas`);
  const names = rule.sousDomaines ? [rule.hote, `*.${rule.hote}`] : [rule.hote];
  return rule.port === null ? names : names.map((name) => `${name}:${rule.port}`);
}

const rules = (tool: string, place: string) => [`${tool}(/${place})`, `${tool}(/${place}/**)`];

const HOOK = fileURLToPath(new URL("./bash-hook.ts", import.meta.url));
const hookBash = (declared: string[]) => [{ matcher: "Bash", hooks: [{ type: "command" as const, command: `"${process.execPath}" "${HOOK}"${declared.map((d) => ` "${encodeURIComponent(d)}"`).join("")}` }] }];

const BRIGADE_HOOK = fileURLToPath(new URL("./brigade-hook.ts", import.meta.url));
const hookBrigade = (worktree: string) => [{ matcher: "Write|Edit", hooks: [{ type: "command" as const, command: `"${process.execPath}" "${BRIGADE_HOOK}" "${encodeURIComponent(worktree)}"` }] }];

export const REFUSAL_INSTRUCTION =
  "Si une commande Bash t'est refusée avec « Permission to use Bash has been denied because Claude Code is running in don't ask mode », ce n'est pas une panne : seules les commandes que le projet déclare pour ses gates et son outil de preuve (`verification` de `.claude/brigade/bac-a-sable.json`) sont autorisées, dans ton worktree, avec leurs arguments et éventuellement précédées de variables (`NOM=valeur`, hors celles du shell). Lance-les telles que le projet les écrit (ses tickets, son CLAUDE.md et son savoir-faire les nomment), pas de `&&`, de `|`, de redirection ni de guillemets, et pas de `cd` hors du worktree ; `mkdir -p <dossier du worktree>` range les images que tu produis ; `git mv`, `mv` et `cp <source> <destination>` déplacent, renomment ou copient des fichiers du worktree, binaires compris (sans option) ; les lectures (`ls`, `cat`, `head`, `tail`, `wc`, `pwd`) passent seules, et on peut tout enchaîner avec `;`. Ne contourne pas un refus : si rien de cela ne convient, dis dans ton compte-rendu ce que tu voulais lancer.";

export function configure(cook: Cook): SandboxConfig {
  const home = path(cook.home, cook.home, "répertoire du compte");
  const forbiddenPaths = unique([...FORBIDDEN_READS.map((relative) => posix.join(home, relative)), ...(cook.prod ?? []).map((access) => path(access, home, "accès de prod"))]);
  const worktree = path(cook.worktree, home, "worktree");
  const declares = cook.lecture === true ? [] : (cook.declaration?.ecriture ?? []).map((entry) => declaredWriting(entry, { worktree, home, interdits: forbiddenPaths, etat: cook.etat }));
  const written = cook.lecture === true ? [] : unique([worktree, ...cook.caches.map((cache) => path(cache, home, "cache du projet")), ...installRights(home), ...declares]);
  for (const place of written) {
    if (under(place, home)) throw new InvalidSandbox(`${place} : un cook n'écrit ni à la racine du compte (${home}), ni au-dessus`);
    const key = forbiddenPaths.find((forbidden) => under(forbidden, place) || under(place, forbidden));
    if (key !== undefined) throw new InvalidSandbox(`${place} : un cook n'y écrirait pas sans toucher à ${key}, qu'il ne doit pas même lire`);
  }
  const readItems = unique((cook.lit ?? []).map((file) => path(file, home, "fichier remis au cook")));
  for (const file of readItems) {
    const key = forbiddenPaths.find((forbidden) => under(forbidden, file));
    if (key !== undefined) throw new InvalidSandbox(`${file} : un fichier remis au cook ne peut pas être sous ${key}, qu'il ne doit pas lire`);
  }
  const hosts = cook.hotes.map((rule) => ({ regle: rule, noms: domains(rule) }));
  const setup = cook.brigade === true;
  return {
    modeDePermission: setup ? "default" : "dontAsk",
    reglages: {
      env: { npm_config_manage_package_manager_versions: "false", ...(cook.exports === undefined ? {} : { CLAUDE_ENV_FILE: cook.exports }) },
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        autoAllowBashIfSandboxed: true,
        excludedCommands: [],
        enableWeakerNestedSandbox: false,
        enableWeakerNetworkIsolation: false,
        filesystem: { allowWrite: written, denyWrite: forbiddenPaths, denyRead: forbiddenPaths },
        network: { allowedDomains: unique([...hosts.flatMap(({ noms: names }) => names), ...networkEntries(cook.services ?? [])]), strictAllowlist: true, allowLocalBinding: true, allowAllUnixSockets: false },
      },
      hooks: { PreToolUse: hookBash(cook.declaration?.verification ?? []), ...(setup ? { PermissionRequest: hookBrigade(written[0]!) } : {}) },
      permissions: {
        allow: unique([
          ...written.map((place) => `Edit(/${place}/**)`),
          ...readItems.map((file) => `Read(/${file})`),
          ...hosts.flatMap(({ regle: rule, noms: names }) => (rule.port === null ? names.map((name) => `WebFetch(domain:${name})`) : [])),
        ]),
        deny: forbiddenPaths.flatMap((forbidden) => [...rules("Read", forbidden), ...rules("Edit", forbidden)]),
        disableBypassPermissionsMode: "disable",
      },
    },
  };
}

export function sandboxArguments(config: SandboxConfig): string[] {
  return ["--permission-mode", config.modeDePermission, "--settings", JSON.stringify(config.reglages), "--append-system-prompt", REFUSAL_INSTRUCTION];
}
