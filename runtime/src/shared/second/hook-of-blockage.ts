import { join, sep } from "node:path";
import { cite1, type Target } from "./hook-of-the-file.ts";
import type { Hooks } from "./launch.ts";

const DELAY_OF_THE_VUE_S = 10;

export function hooksOfBlockage(options: { node: string; cible: Target; script?: string; separateur?: string; views?: string }): Hooks {
  const separator = options.separateur ?? sep;
  const script = options.script ?? join(import.meta.dirname, "blockage-of-second.ts");
  const command = [options.node, script, options.cible.nom, ...(options.views === undefined ? [] : [options.views])].map((word) => cite1(word, separator)).join(" ");
  return { UserPromptSubmit: [{ hooks: [{ type: "command", command, timeout: DELAY_OF_THE_VUE_S }] }] };
}
