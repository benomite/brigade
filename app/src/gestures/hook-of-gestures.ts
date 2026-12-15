// The `SessionStart` hook that gives the project's second the command of the kitchen's gestures (gestures.ts), as the settings of the
// Second tab's launch declare it (launch.ts, `--settings`): `node gestures.ts context <repository>`, at the opening, the resumption and
// after each compaction. Like hook-of-parking.ts, it reads nothing: only Node is imported.
import { join, sep } from "node:path";
import { cite1, EVENT, MATCHER, type Target } from "../second/hook-of-the-file.ts";
import type { Hooks } from "../second/launch.ts";

const DELAY_OF_HOOK_S = 10;

export function hooksOfGestures(options: { node: string; cible: Target; script?: string; separateur?: string }): Hooks {
  const separator = options.separateur ?? sep;
  const script = options.script ?? join(import.meta.dirname, "gestures.ts");
  const words = [options.node, script, "context", options.cible.depot ?? ""].map((word) => cite1(word, separator));
  return { [EVENT]: [{ matcher: MATCHER, hooks: [{ type: "command", command: words.join(" "), timeout: DELAY_OF_HOOK_S }] }] };
}
