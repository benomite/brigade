// A ticket the manager gave no usable gesture is asked of it once more; a second unusable answer parks it `parked` for
// the supervisor with the reason, never `parked:chef` (#5137). The tickets asked once more are kept in
// `manager-retries.json` in the project's state, so a restart between the two answers keeps the count.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

type Deps = { file: string; act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void };

// `given`: the tickets the manager was called on; `unusable`: those its answer gave no usable gesture for.
export function managerRetries({ file, act, log }: Deps) {
  const read = (): number[] => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);
  return async function onManagerEnd(given: number[], unusable: number[], lastWords: string): Promise<void> {
    const asked = new Set(read());
    for (const n of unusable) {
      if (!asked.has(n)) {
        log(`#${n} asked of the manager once more — it gave no usable gesture`);
        continue;
      }
      await act.labels(n, [LABELS.parked]);
      await act.comment(n, `Parked for the supervisor: the manager gave no usable gesture for it, twice. Its last words: ${lastWords.slice(-800) || "none"}`);
      log(`#${n} parked for the supervisor — the manager gave no usable gesture, twice`);
    }
    // A ticket the manager answered, or parked here, starts again from zero.
    writeFileSync(file, JSON.stringify([...unusable.filter((n) => !asked.has(n)), ...[...asked].filter((n) => !given.includes(n))]));
  };
}
