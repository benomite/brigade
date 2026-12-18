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

// The oldest Codex CLI that reads what the adapter writes (`.rules` files, `-c` overrides of what it reads).
export const MINIMUM_VERSION = "0.46.0";
const atLeast = (version: string, minimum: string): boolean => {
  const [a, b] = [version, minimum].map((one) => one.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((a![i] ?? 0) !== (b![i] ?? 0)) return (a![i] ?? 0) > (b![i] ?? 0);
  return true;
};

// What a station's Codex setup is: the output of `codex --version` (null: it did not answer), the platform, and whether a sandbox can be entered.
export type CodexStation = { version: string | null; platform: NodeJS.Platform; enclosure: boolean };

// The safeguards Codex has on this station: an unreadable or old CLI cannot be told what not to read (trusted-text) nor be trusted to honour its
// rules and proxy (network-filter); no sandbox to enter (none handed, or macOS, where Codex's own Seatbelt profile is not written) leaves isolation out.
export function codexSafeguards(station: CodexStation): Partial<Record<Safeguard, string>> {
  const version = station.version === null ? undefined : /\d+\.\d+\.\d+/.exec(station.version)?.[0];
  const current = version !== undefined && atLeast(version, MINIMUM_VERSION);
  const lacks: Safeguard[] = [
    ...(station.enclosure && station.platform !== "darwin" ? [] : ["isolation" as const]),
    ...(current ? [] : (["network-filter", "trusted-text"] as const)),
  ];
  return Object.fromEntries(Object.entries(CODEX_SAFEGUARDS).filter(([name]) => !lacks.includes(name as Safeguard)));
}
