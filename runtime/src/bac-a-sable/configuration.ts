import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import type { Regle } from "./reseau.ts";
import { DECLARATION_BAC_A_SABLE, DeclarationRefusee, type DeclarationBacASable } from "./declaration.ts";
import { droitsDInstallation } from "./installation.ts";
import { entreesReseau, type ServiceLocal } from "./services-locaux.ts";

export const LECTURES_INTERDITES = [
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
  ".config/brigade",
];

export type Cook = { worktree: string; caches: string[]; hotes: Regle[]; home: string; prod?: string[]; lit?: string[]; brigade?: boolean; services?: ServiceLocal[]; declaration?: DeclarationBacASable; etat?: string; lecture?: boolean };

export type Reglages = {
  env: { npm_config_manage_package_manager_versions: "false" };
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
  hooks: { PreToolUse: ReturnType<typeof crochetBash>; PermissionRequest?: ReturnType<typeof crochetBrigade> };
  permissions: { allow: string[]; deny: string[]; disableBypassPermissionsMode: "disable" };
};

export type ConfigDeBacASable = { modeDePermission: "dontAsk" | "default"; reglages: Reglages };

export class BacASableInvalide extends Error {}

const HORS_CHEMIN = /[*?[\]{}()\\\0-\x1f]/;

function chemin(brut: string, home: string, quoi: string): string {
  const deplie = brut === "~" ? home : brut.startsWith("~/") ? posix.join(home, brut.slice(2)) : brut;
  if (!posix.isAbsolute(deplie)) throw new BacASableInvalide(`${quoi} (« ${brut} ») : un chemin absolu est attendu`);
  if (HORS_CHEMIN.test(deplie)) throw new BacASableInvalide(`${quoi} (« ${brut} ») : un chemin ne porte ni motif (* ? [ ] { }), ni parenthèse, ni antislash`);
  const net = posix.normalize(deplie).replace(/\/+$/, "");
  return net === "" ? "/" : net;
}

const sous = (parent: string, enfant: string) => parent === "/" || enfant === parent || enfant.startsWith(`${parent}/`);

const unique = (valeurs: string[]) => [...new Set(valeurs)];

const ETAT_DE_BRIGADE = [".claude"];

const SECRET = /credential|token|secret/i;

function ecritureDeclaree(entree: string, cook: { worktree: string; home: string; interdits: string[]; etat: string | undefined }): string {
  const { worktree, home } = cook;
  const refus = (limite: string) => new DeclarationRefusee(`\`${DECLARATION_BAC_A_SABLE}\`, ecriture « ${entree} » : ${limite} — la déclaration est refusée en entier`);
  const relatif = entree !== "~" && !entree.startsWith("~/") && !posix.isAbsolute(entree);
  let lieu: string;
  try {
    lieu = chemin(relatif ? posix.join(worktree, entree) : entree, home, "dossier déclaré");
  } catch (erreur) {
    throw refus(erreur instanceof Error ? erreur.message : String(erreur));
  }
  if (relatif && !sous(worktree, lieu)) throw refus(`un chemin relatif reste sous le worktree (${worktree}), il n'en sort pas par « .. »`);
  if (SECRET.test(lieu.slice(sous(worktree, lieu) ? worktree.length : 0))) throw refus("un dossier déclaré ne porte pas d'identifiants ni de jetons (credential, token, secret)");
  if (sous(worktree, lieu)) return lieu;
  if (lieu === "/") throw refus("un cook n'écrit jamais à la racine du système de fichiers");
  if (sous(lieu, home)) throw refus(`un cook n'écrit ni dans le compte entier (${home}), ni au-dessus`);
  const proteges = [...cook.interdits, ...ETAT_DE_BRIGADE.map((relatif) => posix.join(home, relatif)), ...(cook.etat === undefined ? [] : [chemin(cook.etat, home, "état du runtime")])];
  const touche = proteges.find((protege) => sous(protege, lieu) || sous(lieu, protege));
  if (touche !== undefined) throw refus(`un dossier déclaré n'est ni ne contient les secrets du chef ou l'état de Brigade (${touche})`);
  return lieu;
}

const HOTE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

function domaines(regle: Regle): string[] {
  if (!HOTE.test(regle.hote)) throw new BacASableInvalide(`hôte de la liste réseau (« ${regle.hote} ») : un nom d'hôte est attendu`);
  if (regle.port !== null && !(Number.isSafeInteger(regle.port) && regle.port >= 1 && regle.port <= 65535)) throw new BacASableInvalide(`hôte ${regle.hote} : le port ${regle.port} n'existe pas`);
  const noms = regle.sousDomaines ? [regle.hote, `*.${regle.hote}`] : [regle.hote];
  return regle.port === null ? noms : noms.map((nom) => `${nom}:${regle.port}`);
}

const regles = (outil: string, lieu: string) => [`${outil}(/${lieu})`, `${outil}(/${lieu}/**)`];

const CROCHET = fileURLToPath(new URL("./crochet-bash.ts", import.meta.url));
const crochetBash = (declarees: string[]) => [{ matcher: "Bash", hooks: [{ type: "command" as const, command: `"${process.execPath}" "${CROCHET}"${declarees.map((d) => ` "${encodeURIComponent(d)}"`).join("")}` }] }];

const CROCHET_DE_BRIGADE = fileURLToPath(new URL("./crochet-brigade.ts", import.meta.url));
const crochetBrigade = (worktree: string) => [{ matcher: "Write|Edit", hooks: [{ type: "command" as const, command: `"${process.execPath}" "${CROCHET_DE_BRIGADE}" "${encodeURIComponent(worktree)}"` }] }];

export const CONSIGNE_DE_REFUS =
  "Si une commande Bash t'est refusée avec « Permission to use Bash has been denied because Claude Code is running in don't ask mode », ce n'est pas une panne : seules les commandes que le projet déclare pour ses gates et son outil de preuve (`verification` de `.claude/brigade/bac-a-sable.json`) sont autorisées, dans ton worktree, avec leurs arguments et éventuellement précédées de variables (`NOM=valeur`, hors celles du shell). Lance-les telles que le projet les écrit (ses tickets, son CLAUDE.md et son savoir-faire les nomment), pas de `&&`, de `|`, de redirection ni de guillemets, et pas de `cd` hors du worktree ; `mkdir -p <dossier du worktree>` range les images que tu produis ; les lectures (`ls`, `cat`, `head`, `tail`, `wc`, `pwd`) passent seules, et on peut tout enchaîner avec `;`. Ne contourne pas un refus : si rien de cela ne convient, dis dans ton compte-rendu ce que tu voulais lancer.";

export function configurer(cook: Cook): ConfigDeBacASable {
  const home = chemin(cook.home, cook.home, "répertoire du compte");
  const interdits = unique([...LECTURES_INTERDITES.map((relatif) => posix.join(home, relatif)), ...(cook.prod ?? []).map((acces) => chemin(acces, home, "accès de prod"))]);
  const worktree = chemin(cook.worktree, home, "worktree");
  const declares = cook.lecture === true ? [] : (cook.declaration?.ecriture ?? []).map((entree) => ecritureDeclaree(entree, { worktree, home, interdits, etat: cook.etat }));
  const ecrits = cook.lecture === true ? [] : unique([worktree, ...cook.caches.map((cache) => chemin(cache, home, "cache du projet")), ...droitsDInstallation(home), ...declares]);
  for (const lieu of ecrits) {
    if (sous(lieu, home)) throw new BacASableInvalide(`${lieu} : un cook n'écrit ni à la racine du compte (${home}), ni au-dessus`);
    const touche = interdits.find((interdit) => sous(interdit, lieu) || sous(lieu, interdit));
    if (touche !== undefined) throw new BacASableInvalide(`${lieu} : un cook n'y écrirait pas sans toucher à ${touche}, qu'il ne doit pas même lire`);
  }
  const lus = unique((cook.lit ?? []).map((fichier) => chemin(fichier, home, "fichier remis au cook")));
  for (const fichier of lus) {
    const touche = interdits.find((interdit) => sous(interdit, fichier));
    if (touche !== undefined) throw new BacASableInvalide(`${fichier} : un fichier remis au cook ne peut pas être sous ${touche}, qu'il ne doit pas lire`);
  }
  const hotes = cook.hotes.map((regle) => ({ regle, noms: domaines(regle) }));
  const setup = cook.brigade === true;
  return {
    modeDePermission: setup ? "default" : "dontAsk",
    reglages: {
      env: { npm_config_manage_package_manager_versions: "false" },
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        autoAllowBashIfSandboxed: true,
        excludedCommands: [],
        enableWeakerNestedSandbox: false,
        enableWeakerNetworkIsolation: false,
        filesystem: { allowWrite: ecrits, denyWrite: interdits, denyRead: interdits },
        network: { allowedDomains: unique([...hotes.flatMap(({ noms }) => noms), ...entreesReseau(cook.services ?? [])]), strictAllowlist: true, allowLocalBinding: true, allowAllUnixSockets: false },
      },
      hooks: { PreToolUse: crochetBash(cook.declaration?.verification ?? []), ...(setup ? { PermissionRequest: crochetBrigade(ecrits[0]!) } : {}) },
      permissions: {
        allow: unique([
          ...ecrits.map((lieu) => `Edit(/${lieu}/**)`),
          ...lus.map((fichier) => `Read(/${fichier})`),
          ...hotes.flatMap(({ regle, noms }) => (regle.port === null ? noms.map((nom) => `WebFetch(domain:${nom})`) : [])),
        ]),
        deny: interdits.flatMap((interdit) => [...regles("Read", interdit), ...regles("Edit", interdit)]),
        disableBypassPermissionsMode: "disable",
      },
    },
  };
}

export function argumentsDuBacASable(config: ConfigDeBacASable): string[] {
  return ["--permission-mode", config.modeDePermission, "--settings", JSON.stringify(config.reglages), "--append-system-prompt", CONSIGNE_DE_REFUS];
}
