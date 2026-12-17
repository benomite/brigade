// The engines that really run: Claude, through its subscription or an API key, and Codex. What the rest of the runtime may know of an engine.
import type { Engine } from "./engine.ts";
import { claude } from "./claude/claude.ts";
import { claudeApiKey } from "./claude-api/claude-api.ts";
import { codex, codexFor, versionOf } from "./codex/codex.ts";

export * from "./engine.ts";
export { engineSwitch, engineSettings, type EngineSwitch, type EngineState } from "./switch.ts";
export const ENGINES: readonly Engine[] = [claude, claudeApiKey, codex];
export const engine: Engine = claude;
export const engineBinary = (env: NodeJS.ProcessEnv): string => env.BRIGADE_CLAUDE_BIN || "claude";
export { configJeton as configCredential, direJeton as sayCredential, masquerLaConsole as maskConsole } from "./claude/token.ts";

// The engine as this station can run it: Codex is what its setup supplies (its CLI's `--version`, its platform, a sandbox to enter);
// Claude is the same everywhere.
export const engineOf = (chosen: Engine, station: { binary: string; platform: NodeJS.Platform; enclosure: boolean; version?: () => string | null }): Engine =>
  chosen.id === "codex" ? codexFor({ version: (station.version ?? (() => versionOf(station.binary)))(), platform: station.platform, enclosure: station.enclosure }) : chosen;

// The binary an engine starts: Codex's own (`BRIGADE_CODEX_BIN`, or `codex`), else the station's.
export const binaryOfEngine = (one: Engine, env: NodeJS.ProcessEnv, binary: string): string => one.id === "codex" ? env.BRIGADE_CODEX_BIN || "codex" : binary;
