// Migration: a project that still has the old network file keeps its hosts. The kitchen reads each of its lines as a tool with
// no command and no secret, next to the tools of `.brigade/tools.json`, until the project moves its hosts there and deletes the file.
import { ruleOf } from "./host-rules.ts";
import { agentHosts, readTools, TOOLS_DECLARATION } from "./tools-declaration.ts";

export const LEGACY_NETWORK_FILE = ".claude/brigade/reseau";

// The old file: one host per line, blank lines and `#` lines skipped.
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

// What a project's cooks may reach besides Anthropic and GitHub: the hosts of its tools without a secret, then the old file's. A missing file is `null`.
export function projectNetwork(toolsText: string | null, legacyText: string | null): { hosts: string[]; problems: string[] } {
  const { tools, problemes } = toolsText === null ? { tools: [], problemes: [] } : readTools(toolsText);
  const legacy = readLegacyHosts(legacyText ?? "");
  return { hosts: [...new Set([...agentHosts(tools), ...legacy.hosts])], problems: [...problemes, ...legacy.problems] };
}
