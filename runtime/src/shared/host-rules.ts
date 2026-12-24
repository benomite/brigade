// La syntaxe d'un hôte que le projet déclare (dans `.brigade/tools.json`) et la règle qui en sort : partagées entre le runtime et l'app.
export type Origin = "anthropic" | "project" | (string & {}); // the other names are the code hosts' (shared/providers.ts)
// `port` nul : 443 et 80. `sousDomaines` : l'hôte et tout ce qui est sous lui.
export type Rule = { hote: string; sousDomaines: boolean; port: number | null; origine: Origin };
const HOTE = /^(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;
export function ruleOf(ligne: string): Rule | string {
  const [, etoile, hote, port] = HOTE.exec(ligne) ?? [];
  if (hote === undefined) return "not a host — expected a name (registry.npmjs.org), `*.` in front for its subdomains, `:port` behind for a port other than 443 and 80; never an address";
  if (port !== undefined && Number(port) > 65535) return "that port does not exist";
  return { hote, sousDomaines: etoile !== undefined, port: port === undefined ? null : Number(port), origine: "project" };
}
