// The app's engine, the one the station is set to (docs/seams.md, "The app's side"): the second, the setup session and the card
// conversations ask it for their command lines, and `claude.ts` or `codex.ts` answers. The choice is read from the station's
// settings file at each use, as the kitchen does: a station set to Codex starts Codex and never `claude`.
import { readFileSync } from "node:fs";
import * as claude from "./claude.ts";
import * as codex from "./codex.ts";

export type AppEngine = {
  id: "claude-subscription" | "codex";
  binary: (env?: NodeJS.ProcessEnv) => string;
  launchOfSecond: typeof claude.launchOfSecond;
  argumentsOfSecond: typeof claude.argumentsOfSecond;
  argumentsOfSetup: typeof claude.argumentsOfSetup;
  argumentsOfTurn: typeof claude.argumentsOfTurn;
  readTurn: typeof claude.readTurn;
  withSettings: typeof claude.withSettings;
  resumes: string;
};

export const CLAUDE: AppEngine = { id: "claude-subscription", binary: claude.engineBinary, launchOfSecond: claude.launchOfSecond, argumentsOfSecond: claude.argumentsOfSecond, argumentsOfSetup: claude.argumentsOfSetup, argumentsOfTurn: claude.argumentsOfTurn, readTurn: claude.readTurn, withSettings: claude.withSettings, resumes: claude.RESUMES };
export const CODEX: AppEngine = { id: "codex", binary: codex.engineBinary, launchOfSecond: codex.launchOfSecond, argumentsOfSecond: codex.argumentsOfSecond, argumentsOfSetup: codex.argumentsOfSetup, argumentsOfTurn: codex.argumentsOfTurn, readTurn: codex.readTurn, withSettings: codex.withSettings, resumes: codex.RESUMES };

// The engine a station's settings name: absent, unreadable or naming no known engine, Claude (the first engine, as the kitchen's switch has it).
export function engineOfSettings(file: string | undefined): AppEngine {
  if (file === undefined) return CLAUDE;
  try {
    const read = JSON.parse(readFileSync(file, "utf8")) as { engine?: unknown };
    return read.engine === CODEX.id ? CODEX : CLAUDE;
  } catch {
    return CLAUDE;
  }
}
