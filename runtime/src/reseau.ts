// Le réseau d'un projet : la liste blanche de ce qu'il joint (Anthropic, GitHub, et les hôtes des outils de son dépôt que l'agent joint), et de
// quoi faire passer par la porte tout ce que le runtime lance. La porte est dans `porte.ts` ; ce qui refuse une
// connexion qui la contourne est l'unité systemd, pas ce code.
import { ruleOf, type Origin, type Rule } from "./shared/host-rules.ts";

export type Regle = Rule;
const PORTS_PAR_DEFAUT = [443, 80];
const domaines = (origine: Origin, ...hotes: string[]): Regle[] => hotes.map((hote) => ({ hote, sousDomaines: true, port: null, origine }));

// Ce sans quoi aucun cook ne travaille. Aucun registre de paquets : ceux du
// projet sont ceux qu'il nomme. GitHub reste ouvert à un projet GitLab seul : le runtime y prend son plugin et ses releases.
export const REGLES_DE_BASE: Regle[] = [...domaines("anthropic", "anthropic.com", "claude.ai", "claude.com"), ...domaines("github", "github.com", "githubusercontent.com")];

// Ce que joint la station elle-même, pas un cook : GitHub redirige le journal d'un job vers son stockage
// (`productionresultssa*.blob.core.windows.net`) et la porte le refusait en 403 (#5561). N'importe qui peut créer un
// compte sur ce stockage : c'est une sortie d'exfiltration, donc jamais dans le socle des cooks.
export const STATION_RULES: Regle[] = [...REGLES_DE_BASE, ...domaines("github", "blob.core.windows.net")];

// La liste blanche d'un projet : le socle, GitLab si l'un de ses services y est, puis ce que son dépôt déclare.
// gitlab.com : API, git et journaux de jobs ; les artefacts passent par un stockage objet, qui reste fermé (n'importe qui peut en louer).
export function reglesDuProjet(hotes: string[], services: { ticketStore: string; codeHost: string } = { ticketStore: "github", codeHost: "github" }): Regle[] {
  return [...REGLES_DE_BASE, ...(services.ticketStore === "gitlab" || services.codeHost === "gitlab" ? domaines("gitlab", "gitlab.com") : []), ...hotes.map(ruleOf).filter((regle) => typeof regle !== "string")];
}

export function autorise(regles: Regle[], hote: string, port: number): boolean {
  const vise = hote.toLowerCase().replace(/\.$/, "");
  return regles.some(
    (regle) => (vise === regle.hote || (regle.sousDomaines && vise.endsWith(`.${regle.hote}`))) && (regle.port === null ? PORTS_PAR_DEFAUT.includes(port) : regle.port === port),
  );
}

// Ce qui fait passer un process par la porte : `claude`, `git`, `gh`, `npm`, `curl` et Node lisent ces variables. La
// boucle locale n'y passe pas — les ports que le setup exporte se joignent directement.
export function variablesDeRelais(port: number): Record<string, string> {
  const porte = `http://127.0.0.1:${port}`;
  const directs = "localhost,127.0.0.1,::1";
  return { HTTPS_PROXY: porte, HTTP_PROXY: porte, https_proxy: porte, http_proxy: porte, NO_PROXY: directs, no_proxy: directs, NODE_USE_ENV_PROXY: "1" };
}

// Fait passer le runtime lui-même par la porte, et tout ce qu'il lancera (ses enfants héritent de son environnement).
export function passerParLaPorte(port: number): void {
  Object.assign(process.env, variablesDeRelais(port));
  // `node:http` pris ici, pas importé : la façade ESM d'un module de Node lit tous ses accesseurs, et celui de
  // `WebSocket` charge undici entier — 80 ms de processeur pour chaque process qui importe ce module.
  process.getBuiltinModule("node:http").setGlobalProxyFromEnv();
}
