// Pourquoi la station de cet ordinateur ne cuit pas un projet : ce qu'elle en dit dans `en-service` (`refuses`, sa raison).
// Un refus qui se lève disparaît de ce fichier : la ligne n'est vraie que tant qu'il y est.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const IN_SERVICE = "en-service";

export function lineOfTheRefusal(root: string, project: string): { line: string; detail: string } | undefined {
  try {
    const said = JSON.parse(readFileSync(join(root, IN_SERVICE), "utf8")) as { refuses?: unknown };
    const refuses = typeof said.refuses === "object" && said.refuses !== null ? (said.refuses as Record<string, unknown>) : {};
    const reason = Object.hasOwn(refuses, project) ? refuses[project] : undefined;
    return typeof reason === "string" && reason.trim() !== "" ? { line: "This computer's kitchen does not cook this project.", detail: reason } : undefined;
  } catch {
    return undefined;
  }
}

// What the station says of a project's closer in `en-service`: whether it serves the project (`servis`), and why the closer opens no closing
// issue (`closers`, one line). No readable file: no station serves it.
export function closerSaid(root: string, project: string): { serves: boolean; reason: string | null } {
  try {
    const said = JSON.parse(readFileSync(join(root, IN_SERVICE), "utf8")) as { servis?: unknown; closers?: unknown };
    const closers = typeof said.closers === "object" && said.closers !== null ? (said.closers as Record<string, unknown>) : {};
    const reason = Object.hasOwn(closers, project) ? closers[project] : undefined;
    return { serves: Array.isArray(said.servis) && said.servis.includes(project), reason: typeof reason === "string" && reason.trim() !== "" ? reason : null };
  } catch {
    return { serves: false, reason: null };
  }
}
