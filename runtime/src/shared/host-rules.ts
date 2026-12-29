export type Origin = "anthropic" | "project" | (string & {});
export type Rule = { hote: string; sousDomaines: boolean; port: number | null; origine: Origin };
const HOST = /^(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;
export function ruleOf(line: string): Rule | string {
  const [, etoile, host, port] = HOST.exec(line) ?? [];
  if (host === undefined) return "not a host — expected a name (registry.npmjs.org), `*.` in front for its subdomains, `:port` behind for a port other than 443 and 80; never an address";
  if (port !== undefined && Number(port) > 65535) return "that port does not exist";
  return { hote: host, sousDomaines: etoile !== undefined, port: port === undefined ? null : Number(port), origine: "project" };
}

const domains = (origin: Origin, ...hosts: string[]): Rule[] => hosts.map((host) => ({ hote: host, sousDomaines: true, port: null, origine: origin }));

export const BASE_RULES: Rule[] = [...domains("anthropic", "anthropic.com", "claude.ai", "claude.com"), ...domains("github", "github.com", "githubusercontent.com")];

export function projectRules(hosts: string[], services: { ticketStore: string; codeHost: string } = { ticketStore: "github", codeHost: "github" }): Rule[] {
  return [...BASE_RULES, ...(services.ticketStore === "gitlab" || services.codeHost === "gitlab" ? domains("gitlab", "gitlab.com") : []), ...hosts.map(ruleOf).filter((rule) => typeof rule !== "string")];
}

export function engineRules(endpointHosts: string[]): Rule[] {
  return endpointHosts.map(ruleOf).flatMap((rule) => (typeof rule === "string" ? [] : [{ ...rule, origine: "engine" }]));
}
