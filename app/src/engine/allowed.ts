import { readFileSync } from "node:fs";
import { join } from "node:path";

type Declared = { engines: string[] | undefined } | { malformed: string };

export function enginesDeclaredBy(folder: string): Declared {
  let file: unknown;
  try {
    file = JSON.parse(readFileSync(join(folder, ".brigade", "kitchen.json"), "utf8"));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { engines: undefined } : { malformed: ".brigade/kitchen.json cannot be read" };
  }
  const engines = typeof file === "object" && file !== null ? (file as { engines?: unknown }).engines : undefined;
  if (engines === undefined) return { engines: undefined };
  if (!Array.isArray(engines) || engines.some((id) => typeof id !== "string" || id === "")) return { malformed: `".engines" in .brigade/kitchen.json is ${JSON.stringify(engines)}: it must be a list of engine ids, such as ["claude-subscription", "codex"]` };
  return { engines: engines as string[] };
}

export function refusalOfEngine(folder: string, engineId: string): string | undefined {
  const declared = enginesDeclaredBy(folder);
  if ("malformed" in declared) return `Nothing was launched, no engine is allowed in this project: ${declared.malformed}.`;
  if (declared.engines === undefined || declared.engines.includes(engineId)) return undefined;
  return `Nothing was launched: this project allows the engines ${declared.engines.length === 0 ? "(none)" : declared.engines.join(", ")}, and the station's app engine is ${engineId}. Change the station's engine in its settings, or the project's "engines" in .brigade/kitchen.json.`;
}
