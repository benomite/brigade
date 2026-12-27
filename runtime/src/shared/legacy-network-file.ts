import { ruleOf } from "./host-rules.ts";
import { agentHosts, readTools } from "./tools-declaration.ts";

export const LEGACY_NETWORK_FILE = ".claude/brigade/reseau";

export function readLegacyHosts(text: string): { hosts: string[]; problems: string[] } {
  const hosts: string[] = [], problems: string[] = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim().toLowerCase();
    if (line === "" || line.startsWith("#") || hosts.includes(line)) return;
    const rule = ruleOf(line);
    if (typeof rule === "string") problems.push(`line ${index + 1} of \`${LEGACY_NETWORK_FILE}\` (“${raw.trim().slice(0, 80)}”): ${rule}`);
    else hosts.push(line);
  });
  return { hosts, problems };
}

export function projectNetwork(toolsText: string | null, legacyText: string | null): { hosts: string[]; problems: string[] } {
  const { tools, problemes: problems } = toolsText === null ? { tools: [], problemes: [] } : readTools(toolsText);
  const legacy = readLegacyHosts(legacyText ?? "");
  return { hosts: [...new Set([...agentHosts(tools), ...legacy.hosts])], problems: [...problems, ...legacy.problems] };
}
