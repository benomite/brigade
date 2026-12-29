import type { Engine } from "./engine.ts";
import { claude } from "./claude/claude.ts";
import { claudeApiKey } from "./claude-api/claude-api.ts";
import { codex, codexFor, versionOf } from "./codex/codex.ts";
import { endpoint, endpointFor } from "./endpoint/endpoint.ts";

export * from "./engine.ts";
export { engineSwitch, engineSettings, type EngineSwitch, type EngineState } from "./switch.ts";
export const ENGINES: readonly Engine[] = [claude, claudeApiKey, codex, endpoint];
export const engine: Engine = claude;
export const engineBinary = (env: NodeJS.ProcessEnv): string => env.BRIGADE_CLAUDE_BIN || "claude";
export { maskConsole as maskConsole } from "./claude/token.ts";

const ON_CODEX_CLI: Record<string, typeof codexFor> = { [codex.id]: codexFor, [endpoint.id]: endpointFor };
export const runsOnCodexCli = (one: Engine): boolean => one.id in ON_CODEX_CLI;

export const engineOf = (chosen: Engine, station: { binary: string; platform: NodeJS.Platform; enclosure: boolean; version?: () => string | null }): Engine =>
  ON_CODEX_CLI[chosen.id]?.({ version: (station.version ?? (() => versionOf(station.binary)))(), platform: station.platform, enclosure: station.enclosure }) ?? chosen;

export const binaryOfEngine = (one: Engine, env: NodeJS.ProcessEnv, binary: string): string => runsOnCodexCli(one) ? env.BRIGADE_CODEX_BIN || "codex" : binary;
