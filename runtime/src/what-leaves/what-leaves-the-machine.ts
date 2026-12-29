import { GITHUB, ruleOf, type ReadOfKitchenSettings } from "../shared/index.ts";
import { projectRules, type HostRule } from "../sandbox/index.ts";

export const engineRules = (endpointHosts: string[]): HostRule[] => endpointHosts.map(ruleOf).flatMap((rule) => (typeof rule === "string" ? [] : [{ ...rule, origine: "engine" }]));

const hostOf = (rule: HostRule) => `${rule.sousDomaines ? "*." : ""}${rule.hote}${rule.port === null ? "" : `:${rule.port}`}`;
const line = (what: string, rules: HostRule[], ...origins: string[]) => `${what}: ${rules.filter((rule) => origins.includes(rule.origine)).map(hostOf).join(", ") || "nothing"}`;

export function whatLeavesTheMachine(endpointHosts: string[]) {
  return (read: ReadOfKitchenSettings) => {
    if ("sans" in read || "unreadable" in read.settings || read.settings.engines === undefined) return [];
    const { settings, tools } = read;
    const rules = [...projectRules([...tools.tools.flatMap((tool) => tool.hosts), ...tools.legacyHosts], settings.providers ?? GITHUB), ...engineRules(endpointHosts)];
    const station = endpointHosts.some((host) => typeof ruleOf(host) === "string") ? ["model endpoint: the station itself"] : [];
    const lines = [line("code host", rules, "github", "gitlab"), line("Claude API", rules, "anthropic"), line("model endpoint", rules, "engine"), ...station, line("project hosts", rules, "project")];
    return [{ name: "what leaves the machine", key: "what leaves the machine", value: lines.join("\n"), does: "What the relay lets out for this project (docs/what-leaves-the-machine.md).", problems: [] }];
  };
}
