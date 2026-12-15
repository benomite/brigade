// La déclaration réseau d'un projet (`.claude/brigade/reseau`) et ses règles : partagées entre le runtime et l'app, qui la montre.
// Ce que le dépôt du projet déclare : un hôte par ligne.
export const NETWORK_DECLARATION = ".claude/brigade/reseau";
export type Origin = "anthropic" | "github" | "gitlab" | "project";
// `port` nul : 443 et 80. `sousDomaines` : l'hôte et tout ce qui est sous lui.
export type Rule = { hote: string; sousDomaines: boolean; port: number | null; origine: Origin };
const HOTE = /^(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;
export function ruleOf(ligne: string): Rule | string {
  const [, etoile, hote, port] = HOTE.exec(ligne) ?? [];
  if (hote === undefined) return "not a host — expected a name (registry.npmjs.org), `*.` in front for its subdomains, `:port` behind for a port other than 443 and 80; never an address";
  if (port !== undefined && Number(port) > 65535) return "that port does not exist";
  return { hote, sousDomaines: etoile !== undefined, port: port === undefined ? null : Number(port), origine: "project" };
}
// Lit la déclaration du dépôt. `hotes` : les lignes qui ouvrent quelque chose,
// telles qu'elles s'écrivent ; `problemes` : celles qui n'ouvrent rien.
export function readDeclaration(texte: string): { hotes: string[]; problemes: string[] } {
  const hotes: string[] = [];
  const problemes: string[] = [];
  texte.split("\n").forEach((brute, rang) => {
    const ligne = brute.trim().toLowerCase();
    if (ligne === "" || ligne.startsWith("#") || hotes.includes(ligne)) return;
    const regle = ruleOf(ligne);
    if (typeof regle === "string") problemes.push(`line ${rang + 1} of \`${NETWORK_DECLARATION}\` (“${brute.trim().slice(0, 80)}”): ${regle}`);
    else hotes.push(ligne);
  });
  return { hotes, problemes };
}
