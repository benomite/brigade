import { sep } from "node:path";
import type { Hooks } from "./launch.ts";
export const EVENT = "SessionStart";
export const MATCHER = "startup|resume|compact";
const DELAY_OF_HOOK_S = 45;

export type Target = { nom: string; depot?: string; base?: string; tickets?: string; hosting?: string };

export const hostingWords = (target: Target): string[] => (target.hosting === undefined ? [] : ["--hosting", target.hosting]);

export const cite1 = (word: string, separator: string) => `'${(separator === "\\" ? word.replaceAll("\\", "/") : word).replaceAll("'", `'\\''`)}'`;

export const sessionStartHook = (words: string[], separator: string | undefined, timeout: number): Hooks => ({ [EVENT]: [{ matcher: MATCHER, hooks: [{ type: "command", command: words.map((word) => cite1(word, separator ?? sep)).join(" "), timeout }] }] });

export function hooksOfTheFile(options: { node: string; gh: string; cible: Target; script: string; separateur?: string }): Hooks {
  return sessionStartHook([options.node, options.script, ...hostingWords(options.cible), options.cible.nom, options.cible.depot ?? "", options.gh], options.separateur, DELAY_OF_HOOK_S);
}
