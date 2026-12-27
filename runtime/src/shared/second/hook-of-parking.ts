import { sep } from "node:path";
import { cite1, EVENT, hostingWords, MATCHER, type Target } from "./hook-of-the-file.ts";
import type { Hooks } from "./launch.ts";

const DELAY_OF_HOOK_S = 10;

export function hooksOfParking(options: { node: string; cible: Target; script: string; separateur?: string }): Hooks {
  const separator = options.separateur ?? sep;
  const script = options.script;
  const words = [options.node, script, ...hostingWords(options.cible), "context", options.cible.depot ?? "", ...(options.cible.tickets === "gitlab" ? ["gitlab"] : [])].map((word) => cite1(word, separator));
  return { [EVENT]: [{ matcher: MATCHER, hooks: [{ type: "command", command: words.join(" "), timeout: DELAY_OF_HOOK_S }] }] };
}
