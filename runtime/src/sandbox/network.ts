import { BASE_HOST_RULES, projectHostRules, type Rule } from "../shared/index.ts";

export type HostRule = Rule;
const DEFAULT_PORTS = [443, 80];
export const BASE_RULES: HostRule[] = BASE_HOST_RULES;

export const STATION_RULES: HostRule[] = [...BASE_RULES, { hote: "blob.core.windows.net", sousDomaines: true, port: null, origine: "github" }];

export const projectRules: (hosts: string[], services?: { ticketStore: string; codeHost: string }) => HostRule[] = projectHostRules;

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
