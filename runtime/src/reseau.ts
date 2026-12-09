// Le réseau d'un projet : la liste blanche de ce qu'il joint — Anthropic,
// GitHub, et ce que son dépôt déclare —, et de quoi faire passer par la porte
// tout ce que le runtime lance. La porte elle-même est dans `porte.ts` ; ce
// qui refuse une connexion qui la contourne est l'unité systemd, pas ce code.
import { createSocket } from "node:dgram";
import { readNumber } from "./invalid-config.ts";

// Ce que le dépôt du projet déclare : un hôte par ligne.
export const DECLARATION_RESEAU = ".claude/brigade/reseau";

export type Origine = "anthropic" | "github" | "project";

// `port` nul : 443 et 80. `sousDomaines` : l'hôte et tout ce qui est sous lui.
export type Regle = { hote: string; sousDomaines: boolean; port: number | null; origine: Origine };

const PORTS_PAR_DEFAUT = [443, 80];

const domaines = (origine: Origine, ...hotes: string[]): Regle[] => hotes.map((hote) => ({ hote, sousDomaines: true, port: null, origine }));

// Ce sans quoi aucun cook ne travaille. Aucun registre de paquets : ceux du
// projet sont ceux qu'il nomme.
export const REGLES_DE_BASE: Regle[] = [...domaines("anthropic", "anthropic.com", "claude.ai", "claude.com"), ...domaines("github", "github.com", "githubusercontent.com")];

// Ce que joint la station elle-même, pas un cook : GitHub redirige le journal
// d'un job vers son stockage (`productionresultssa*.blob.core.windows.net`) et
// la porte le refusait en 403 (#5561). N'importe qui peut créer un compte sur
// ce stockage : c'est une sortie d'exfiltration, donc jamais dans le socle des cooks.
export const REGLES_DE_LA_STATION: Regle[] = [...REGLES_DE_BASE, ...domaines("github", "blob.core.windows.net")];

export const POURQUOI: Record<Origine, string> = {
  anthropic: "Anthropic — the model, through the Max connection",
  github: "GitHub — the repository, the issues, the archives",
  project: `declared by the repository (\`${DECLARATION_RESEAU}\`)`,
};

// Un nom d'hôte, un `*.` devant pour ses sous-domaines, un port derrière pour
// autre chose que 443 et 80. Deux labels au moins : `*.com` ouvrirait un bout
// d'Internet, pas un hôte du projet. Jamais une adresse : le dernier label
// commence par une lettre.
const HOTE = /^(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;

function regleDe(ligne: string): Regle | string {
  const [, etoile, hote, port] = HOTE.exec(ligne) ?? [];
  if (hote === undefined) return "not a host — expected a name (registry.npmjs.org), `*.` in front for its subdomains, `:port` behind for a port other than 443 and 80; never an address";
  if (port !== undefined && Number(port) > 65535) return "that port does not exist";
  return { hote, sousDomaines: etoile !== undefined, port: port === undefined ? null : Number(port), origine: "project" };
}

// Lit la déclaration du dépôt. `hotes` : les lignes qui ouvrent quelque chose,
// telles qu'elles s'écrivent ; `problemes` : celles qui n'ouvrent rien.
export function lireDeclaration(texte: string): { hotes: string[]; problemes: string[] } {
  const hotes: string[] = [];
  const problemes: string[] = [];
  texte.split("\n").forEach((brute, rang) => {
    const ligne = brute.trim().toLowerCase();
    if (ligne === "" || ligne.startsWith("#") || hotes.includes(ligne)) return;
    const regle = regleDe(ligne);
    if (typeof regle === "string") problemes.push(`line ${rang + 1} of \`${DECLARATION_RESEAU}\` (“${brute.trim().slice(0, 80)}”): ${regle}`);
    else hotes.push(ligne);
  });
  return { hotes, problemes };
}

// La liste blanche d'un projet : le socle, puis ce que son dépôt déclare.
export function reglesDuProjet(hotes: string[]): Regle[] {
  return [...REGLES_DE_BASE, ...hotes.map(regleDe).filter((regle) => typeof regle !== "string")];
}

export function autorise(regles: Regle[], hote: string, port: number): boolean {
  const vise = hote.toLowerCase().replace(/\.$/, "");
  return regles.some(
    (regle) => (vise === regle.hote || (regle.sousDomaines && vise.endsWith(`.${regle.hote}`))) && (regle.port === null ? PORTS_PAR_DEFAUT.includes(port) : regle.port === port),
  );
}

export const direRegle = (regle: Regle) => `${regle.hote}${regle.sousDomaines ? " and its subdomains" : ""}${regle.port === null ? "" : `, port ${regle.port}`}`;

// Lit `BRIGADE_PROXY_PORT` : le port de la porte du projet, sur la boucle
// locale. Sans la variable, null : le réseau est ouvert, et le runtime le dit.
export function configReseau(env: NodeJS.ProcessEnv): number | null {
  const port = readNumber(env, "BRIGADE_PROXY_PORT", 0, "a port, from 1 to 65535", (valeur) => Number.isSafeInteger(valeur) && valeur >= 1 && valeur <= 65535);
  return port === 0 ? null : port;
}

// Ce qui fait passer un process par la porte : `claude`, `git`, `gh`, `npm`,
// `curl` et Node lisent ces variables. La boucle locale n'y passe pas — les
// ports que le setup exporte se joignent directement.
export function variablesDeRelais(port: number): Record<string, string> {
  const porte = `http://127.0.0.1:${port}`;
  const directs = "localhost,127.0.0.1,::1";
  return { HTTPS_PROXY: porte, HTTP_PROXY: porte, https_proxy: porte, http_proxy: porte, NO_PROXY: directs, no_proxy: directs, NODE_USE_ENV_PROXY: "1" };
}

// Fait passer le runtime lui-même par la porte, et tout ce qu'il lancera :
// ses enfants héritent de son environnement.
export function passerParLaPorte(port: number): void {
  Object.assign(process.env, variablesDeRelais(port));
  // `node:http` pris ici, pas importé : la façade ESM d'un module de Node lit
  // tous ses accesseurs, et celui de `WebSocket` charge undici entier — 80 ms
  // de processeur pour chaque process qui importe ce module, jusqu'aux
  // commandes du chef qui ne passent jamais par la porte.
  process.getBuiltinModule("node:http").setGlobalProxyFromEnv();
}

// Une adresse que personne ne porte (TEST-NET-1), sur le port où tout se
// jette : un datagramme y part sans que rien ne réponde.
const NULLE_PART = { adresse: "192.0.2.1", port: 9 };
const DELAI_DE_SONDE_MS = 2000;

// Ce qu'il faut d'une prise UDP pour sonder.
export type Envoyer = (adresse: string, port: number, rendu: (erreur: NodeJS.ErrnoException | null) => void) => void;

const envoyerUnDatagramme: Envoyer = (adresse, port, rendu) => {
  const prise = createSocket("udp4");
  prise.once("error", (erreur) => rendu(erreur));
  prise.send("", port, adresse, (erreur) => {
    prise.close();
    rendu(erreur);
  });
};

// L'unité refuse-t-elle ce qui contourne la porte ? Un datagramme, pas une
// connexion : le filtre de l'unité jette les paquets à la sortie, et le noyau
// rend ce refus à qui envoie (`EPERM`) — alors qu'une connexion TCP dont le
// premier paquet est jeté attend, filtre ou pas. Vrai : le noyau a refusé
// l'envoi. Faux : il est parti. Null : rien ne se prouve (aucune route, ou
// pas de réponse). Le verdict reste à confirmer sur la machine : voir la
// recette.
export function sonderLeFiltre(envoyer: Envoyer = envoyerUnDatagramme): Promise<boolean | null> {
  return new Promise((resoudre) => {
    const delai = setTimeout(() => resoudre(null), DELAI_DE_SONDE_MS);
    envoyer(NULLE_PART.adresse, NULLE_PART.port, (erreur) => {
      clearTimeout(delai);
      resoudre(erreur === null ? false : erreur.code === "EPERM" || erreur.code === "EACCES" ? true : null);
    });
  });
}
