import { ruleOf, type Origin, type Rule } from "../shared/index.ts";

export type HostRule = Rule;
const DEFAULT_PORTS = [443, 80];
const domains = (origin: Origin, ...hosts: string[]): HostRule[] => hosts.map((host) => ({ hote: host, sousDomaines: true, port: null, origine: origin }));

export const BASE_RULES: HostRule[] = [...domains("anthropic", "anthropic.com", "claude.ai", "claude.com"), ...domains("github", "github.com", "githubusercontent.com")];

export const STATION_RULES: HostRule[] = [...BASE_RULES, ...domains("github", "blob.core.windows.net")];

export function projectRules(hosts: string[], services: { ticketStore: string; codeHost: string } = { ticketStore: "github", codeHost: "github" }, engineHosts: string[] = []): HostRule[] {
  return [...BASE_RULES, ...(services.ticketStore === "gitlab" || services.codeHost === "gitlab" ? domains("gitlab", "gitlab.com") : []), ...hosts.map(ruleOf).filter((rule) => typeof rule !== "string"), ...engineHosts.map(ruleOf).flatMap((rule) => (typeof rule === "string" ? [] : [{ ...rule, origine: "engine" }]))];
}

export function allows(rules: HostRule[], host: string, port: number): boolean {
  const aims = host.toLowerCase().replace(/\.$/, "");
  return rules.some(
    (rule) => (aims === rule.hote || (rule.sousDomaines && aims.endsWith(`.${rule.hote}`))) && (rule.port === null ? DEFAULT_PORTS.includes(port) : rule.port === port),
  );
}

export function proxyVariables(port: number): Record<string, string> {
  const door = `http://127.0.0.1:${port}`;
  const direct = "localhost,127.0.0.1,::1";
  return { HTTPS_PROXY: door, HTTP_PROXY: door, https_proxy: door, http_proxy: door, NO_PROXY: direct, no_proxy: direct, NODE_USE_ENV_PROXY: "1" };
}

export function throughTheDoor(port: number): void {
  Object.assign(process.env, proxyVariables(port));
  process.getBuiltinModule("node:http").setGlobalProxyFromEnv();
}
