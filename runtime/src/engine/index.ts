// The engines that really run: Claude, through its subscription. What the rest of the runtime may know of an engine.
import type { Engine } from "./engine.ts";
import { claude } from "./claude/claude.ts";

export * from "./engine.ts";
export { engineSwitch, engineSettings, type EngineSwitch, type EngineState } from "./switch.ts";
export const ENGINES: readonly Engine[] = [claude];
export const engine: Engine = claude;
export const engineBinary = (env: NodeJS.ProcessEnv): string => env.BRIGADE_CLAUDE_BIN || "claude";
export { configJeton as configCredential, direJeton as sayCredential, masquerLaConsole as maskConsole } from "./claude/token.ts";
