// The engines that really run: Claude, through its subscription. What the rest of the runtime may know of an engine.
import type { Engine } from "./engine.ts";
import { claude } from "./claude/claude.ts";

export * from "./engine.ts";
export const ENGINES: readonly Engine[] = [claude];
export const engine: Engine = claude;
// The program that starts the engine.
export const engineBinary = (env: NodeJS.ProcessEnv): string => env.BRIGADE_CLAUDE_BIN || "claude";
// Read at the station's start, and masked in everything the runtime keeps or publishes (the credential of the engine).
export { configJeton as configCredential, direJeton as sayCredential, masquerLaConsole as maskConsole } from "./claude/token.ts";
