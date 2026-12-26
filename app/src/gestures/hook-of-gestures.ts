// The `SessionStart` hook that gives the project's second the command of the kitchen's gestures (gestures.ts), as the settings of the
// Second tab's launch declare it (launch.ts, `--settings`): `node gestures.ts context <repository>`, at the opening, the resumption and
// after each compaction. Like hook-of-parking.ts, it reads nothing: only Node is imported.
import { join } from "node:path";
import { sessionStartHook, type Target } from "../../../runtime/src/shared/second/hook-of-the-file.ts";
import type { Hooks } from "../../../runtime/src/shared/second/launch.ts";
const DELAY_OF_HOOK_S = 10;

export function hooksOfGestures(options: { node: string; cible: Target; script?: string; separateur?: string }): Hooks {
  return sessionStartHook([options.node, options.script ?? join(import.meta.dirname, "gestures.ts"), "context", options.cible.depot ?? ""], options.separateur, DELAY_OF_HOOK_S);
}
