import { readState, writeState } from "../shared/index.ts";
import { LABELS } from "./decide.ts";
import type { Gestures } from "./gestures.ts";

type Deps = { file: string; act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void };

export function managerRetries({ file, act, log }: Deps) {
  const read = (): number[] => readState(file, [], log);
  return async function onManagerEnd(given: number[], unusable: number[], lastWords: string): Promise<void> {
    const asked = new Set(read());
    for (const n of unusable) {
      if (!asked.has(n)) { log(`#${n} asked of the manager once more — it gave no usable gesture`); continue; }
      await act.labels(n, [LABELS.parked]);
      await act.comment(n, `Parked for the supervisor: the manager gave no usable gesture for it, twice. Its last words: ${lastWords.slice(-800) || "none"}`);
      log(`#${n} parked for the supervisor — the manager gave no usable gesture, twice`);
    }
    writeState(file, [...unusable.filter((n) => !asked.has(n)), ...[...asked].filter((n) => !given.includes(n))]);
  };
}
