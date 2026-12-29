import { GITHUB, type Providers } from "./providers.ts";
import { engineRules, projectRules, ruleOf, type Rule } from "./host-rules.ts";
import type { Tool } from "./tools-declaration.ts";

export type StationEngineSettings = { endpointHosts: string[] };

const hostOf = (rule: Rule) => `${rule.sousDomaines ? "*." : ""}${rule.hote}${rule.port === null ? "" : `:${rule.port}`}`;
const hostsOf = (rules: Rule[], ...origins: string[]) => rules.filter((rule) => origins.includes(rule.origine)).map(hostOf);
const line = (what: string, hosts: string[]) => `${what}: ${hosts.length === 0 ? "nothing" : hosts.join(", ")}`;

export function whatLeavesTheMachine(declared: { providers?: Providers; tools: Tool[]; legacyHosts: string[] }, station: StationEngineSettings): string[] {
  const toolHosts = declared.tools.flatMap((tool) => tool.hosts);
  const rules = projectRules([...toolHosts, ...declared.legacyHosts], declared.providers ?? GITHUB);
  const endpoint = station.endpointHosts.flatMap((host) => (typeof ruleOf(host) === "string" ? ["the station itself"] : [hostOf(engineRules([host])[0] as Rule)]));
  const ofTool = (tool: Tool) => line(`tool ${tool.name}`, tool.hosts.flatMap((host) => (typeof ruleOf(host) === "string" ? [] : [hostOf(ruleOf(host) as Rule)])));
  return [
    line("code host", hostsOf(rules, "github", "gitlab")),
    line("Claude API", hostsOf(rules, "anthropic")),
    ...(endpoint.length === 0 ? [] : [line("model endpoint", endpoint)]),
    ...declared.tools.map(ofTool),
    ...(declared.legacyHosts.length === 0 ? [] : [line("old network file", declared.legacyHosts.flatMap((host) => (typeof ruleOf(host) === "string" ? [] : [hostOf(ruleOf(host) as Rule)])))]),
  ];
}
