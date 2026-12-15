// The safeguards of Brigade's security goal, shared by the runtime's engine seam and the app's: an engine that cannot supply one cooks nothing.
export const SAFEGUARDS = {
  isolation: "the agent is isolated to its project: it runs in the sandbox it is handed and loads no account, setting or memory beyond it",
  "network-filter": "the agent is behind its project's network filter: it leaves through the relay it is handed, and only through it",
  "trusted-text": "the agent reads only trusted text: nothing but its input (no plugin, skill, hook, memory or outside server)",
} as const;
export type Safeguard = keyof typeof SAFEGUARDS;

// How the Claude adapter supplies each safeguard (both seams run on it).
export const CLAUDE_SAFEGUARDS: Partial<Record<Safeguard, string>> = {
  isolation: "launched inside the sandbox's enclosure; no account setting, plugin or memory is loaded",
  "network-filter": "its traffic goes through the project's relay variables",
  "trusted-text": "no setting source, no skill, no MCP server: only the input",
};

// How the Codex adapter supplies each safeguard (both seams run on it).
export const CODEX_SAFEGUARDS: Partial<Record<Safeguard, string>> = {
  isolation: "launched inside the sandbox it is handed; its CODEX_HOME is a private folder of the agent's own, so no account setting, login or memory of the machine is loaded",
  "network-filter": "its traffic goes through the project's relay variables; no key of another account reaches it",
  "trusted-text": "no AGENTS.md, MCP server, hook, plugin, memory or skill (the repository's, the machine's, the ones shipped with Codex) is read: only the input",
};

// The first safeguard an engine cannot supply, named; null when it supplies all of them.
export function missingSafeguard(engine: { name: string; safeguards: Partial<Record<Safeguard, string>> }): string | null {
  const missing = (Object.keys(SAFEGUARDS) as Safeguard[]).find((one) => !engine.safeguards[one]);
  return missing === undefined ? null : `engine ${engine.name} cannot supply the safeguard "${missing}": ${SAFEGUARDS[missing]}`;
}

// Without its safeguards nothing is started: throws, naming the one the engine cannot supply (the app's seams call it before each launch).
export function assertSafeguards(name: string, safeguards: Partial<Record<Safeguard, string>>): void {
  const missing = missingSafeguard({ name, safeguards });
  if (missing !== null) throw new Error(missing);
}
