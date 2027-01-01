import { atLeast } from "./sandbox-probes.ts";
export const SAFEGUARDS = {
  isolation: "the agent is isolated to its project: it runs in the sandbox it is handed and loads no account, setting or memory beyond it",
  "network-filter": "the agent is behind its project's network filter: it leaves through the relay it is handed, and only through it",
  "trusted-text": "the agent reads only trusted text: nothing but its input (no plugin, skill, hook, memory or outside server)",
} as const;
export type Safeguard = keyof typeof SAFEGUARDS;
type Supplied = Partial<Record<Safeguard, string>>;

export const CLAUDE_SAFEGUARDS: Supplied = {
  isolation: "launched inside the sandbox's enclosure; no account setting, plugin or memory is loaded",
  "network-filter": "its traffic goes through the project's relay variables",
  "trusted-text": "no setting source, no skill, no MCP server: only the input",
};

export const CODEX_SAFEGUARDS: Supplied = {
  isolation: "launched inside the sandbox it is handed; its CODEX_HOME is a private folder of the agent's own, so no account setting, login or memory of the machine is loaded",
  "network-filter": "its traffic goes through the project's relay variables; no key of another account reaches it",
  "trusted-text": "no AGENTS.md, MCP server, hook, plugin, memory or skill (the repository's, the machine's, the ones shipped with Codex) is read: only the input",
};

export function missingSafeguard(engine: { name: string; safeguards: Supplied }): string | null {
  const missing = (Object.keys(SAFEGUARDS) as Safeguard[]).find((one) => !engine.safeguards[one]);
  return missing === undefined ? null : `engine ${engine.name} cannot supply the safeguard "${missing}": ${SAFEGUARDS[missing]}`;
}

export function assertSafeguards(name: string, safeguards: Supplied): void {
  const missing = missingSafeguard({ name, safeguards });
  if (missing !== null) throw new Error(missing);
}

export const MINIMUM_VERSION = "0.46.0";

const without = (safeguards: Supplied, lacks: Safeguard[]): Supplied =>
  Object.fromEntries(Object.entries(safeguards).filter(([name]) => !lacks.includes(name as Safeguard)));

const enclosed = (safeguards: Supplied, enclosure: boolean): Supplied => (enclosure ? safeguards : without(safeguards, ["isolation"]));

export type CodexStation = { version: string | null; enclosure: boolean };

export function codexSafeguards(station: CodexStation): Supplied {
  const version = station.version === null ? undefined : /\d+\.\d+\.\d+/.exec(station.version)?.[0];
  const current = version !== undefined && atLeast(version, MINIMUM_VERSION);
  return enclosed(current ? CODEX_SAFEGUARDS : without(CODEX_SAFEGUARDS, ["network-filter", "trusted-text"]), station.enclosure);
}

export const safeguardsOn = (onCodexCli: boolean, station: CodexStation): Supplied => (onCodexCli ? codexSafeguards(station) : enclosed(CLAUDE_SAFEGUARDS, station.enclosure));
