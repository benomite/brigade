// The app's engine, the one the station's settings name (docs/seams.md, "The app's side"), read at each use: Codex or, by default, Claude.
import { readFileSync } from "node:fs";
import * as claude from "./claude.ts";
import * as codex from "./codex.ts";

export type AppEngine = Omit<typeof claude, "RESUMES"> & { id: string; RESUMES: string };
export const CLAUDE: AppEngine = { id: "claude-subscription", ...claude };
export const CODEX: AppEngine = { id: "codex", ...codex };
export function engineOfSettings(file: string | undefined): AppEngine {
  try {
    return (JSON.parse(readFileSync(file ?? "", "utf8")) as { engine?: unknown }).engine === CODEX.id ? CODEX : CLAUDE;
  } catch {
    return CLAUDE;
  }
}
