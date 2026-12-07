// A split stopped partway is finished from what exists at the next turn (#5136), a few times: then its ticket waits for
// the supervisor and the run is forgotten. The count lives in the run's `applied.json`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LABELS } from "./kitchen/decide.ts";
import { parseActions } from "./final-answer.ts";
import { parseAgentActions, type Applied } from "./kitchen/agents.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { SplitStopped } from "./split.ts";

const SPLIT_TRIES = 5; // turns a stopped split is replayed before its ticket is parked

export const readApplied = (file: string): Applied | undefined => { try { return JSON.parse(readFileSync(file, "utf8")) as Applied; } catch { return undefined; } };

// True while the run is kept to be replayed; false once its ticket is parked and the run can be forgotten.
export async function replayStoppedSplit(dir: string, error: SplitStopped, { act, log }: { act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void }): Promise<boolean> {
  const file = join(dir, "applied.json"), applied = readApplied(file) ?? { done: 0, acted: [], tries: 0 };
  applied.tries += 1; writeFileSync(file, JSON.stringify(applied));
  if (applied.tries < SPLIT_TRIES) return true;
  await act.labels(error.issue, [LABELS.parked]).catch(() => {}); await act.comment(error.issue, `The kitchen's manager: Parked: its split stopped ${SPLIT_TRIES} times (${error.message.slice(0, 300)}).`).catch(() => {});
  log(`#${error.issue} parked — its split stopped ${SPLIT_TRIES} times`);
  return false;
}

// The end of a manager's run: its gestures are applied (replayed from `applied.json` after a stop), the temporary errors
// are kept for later, and a ticket it gave no usable gesture is asked once more, then parked for the supervisor (#5137).
type Ended = { dir: string; kind: string; result: string; given?: number[] };
export async function applyManagerEnd(run: Ended, deps: { apply: (actions: ReturnType<typeof parseAgentActions>, resume: Applied | undefined, failed: Map<number, string>, save: (applied: Applied) => void) => Promise<Set<number>>; onTemporary: (failed: Map<number, string>, acted: Set<number>) => Promise<Set<number>>; managerRetry: (given: number[], unusable: number[], result: string) => Promise<unknown>; issues: Map<number, unknown> }): Promise<void> {
  const file = join(run.dir, "applied.json"), failed = new Map<number, string>();
  const acted = await deps.apply(parseAgentActions(run.result), readApplied(file), failed, (applied) => writeFileSync(file, JSON.stringify(applied)));
  const later = await deps.onTemporary(failed, acted);
  // An empty list of actions says "nothing to do": no ticket is unusable (#5428).
  const nothing = parseActions(run.result)?.length === 0;
  if (run.given !== undefined) await deps.managerRetry(run.given, nothing ? [] : run.given.filter((one) => !acted.has(one) && !later.has(one) && deps.issues.has(one)), run.result);
}
