import type { Engine } from "./engine.ts";
import { claude } from "./claude/claude.ts";
import { claudeApiKey } from "./claude-api/claude-api.ts";
import { codex, codexFor, versionOf } from "./codex/codex.ts";

export * from "./engine.ts";
export { engineSwitch, engineSettings, type EngineSwitch, type EngineState } from "./switch.ts";
export const ENGINES: readonly Engine[] = [claude, claudeApiKey, codex];
export const engine: Engine = claude;
export const engineBinary = (env: NodeJS.ProcessEnv): string => env.BRIGADE_CLAUDE_BIN || "claude";
export { masquerLaConsole as maskConsole } from "./claude/token.ts";

export const engineOf = (chosen: Engine, station: { binary: string; platform: NodeJS.Platform; enclosure: boolean; version?: () => string | null }): Engine =>
  chosen.id === "codex" ? codexFor({ version: (station.version ?? (() => versionOf(station.binary)))(), platform: station.platform, enclosure: station.enclosure }) : chosen;

export const binaryOfEngine = (one: Engine, env: NodeJS.ProcessEnv, binary: string): string => one.id === "codex" ? env.BRIGADE_CODEX_BIN || "codex" : binary;
