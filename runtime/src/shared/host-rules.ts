export type Origin = "anthropic" | "project" | (string & {});
export type Rule = { hote: string; sousDomaines: boolean; port: number | null; origine: Origin };
const HOST = /^(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;
export function ruleOf(line: string): Rule | string {
  const [, etoile, host, port] = HOST.exec(line) ?? [];
  if (host === undefined) return "not a host — expected a name (registry.npmjs.org), `*.` in front for its subdomains, `:port` behind for a port other than 443 and 80; never an address";
  if (port !== undefined && Number(port) > 65535) return "that port does not exist";
  return { hote: host, sousDomaines: etoile !== undefined, port: port === undefined ? null : Number(port), origine: "project" };
}
