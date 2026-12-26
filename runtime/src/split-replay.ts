// A split stopped partway is finished from what exists at the next turn, a few times: then its ticket waits for
// the supervisor and the run is forgotten. The count lives in the run's `applied.json`.
import { join } from "node:path";
import { readText, readState, writeState } from "./read-json.ts";
import { LABELS } from "./kitchen/decide.ts";
import { parseActions } from "./final-answer.ts";
import { parseAgentActions, type Applied } from "./kitchen/agents.ts";
import type { Gestures } from "./kitchen/gestures.ts";
import type { SplitStopped } from "./split.ts";

const SPLIT_TRIES = 5; // turns a stopped split is replayed before its ticket is parked

export const readApplied = (file: string, log: (line: string) => void) => readState<Applied | undefined>(file, undefined, log);

// True while the run is kept to be replayed; false once its ticket is parked and the run can be forgotten.
export async function replayStoppedSplit(dir: string, error: SplitStopped, { act, log }: { act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void }): Promise<boolean> {
  const file = join(dir, "applied.json"), applied = readApplied(file, log) ?? { done: 0, acted: [], tries: 0 };
  applied.tries += 1; writeState(file, applied);
  if (applied.tries < SPLIT_TRIES) return true;
  await act.labels(error.issue, [LABELS.parked]).catch(() => {}); await act.comment(error.issue, `The kitchen's manager: Parked: its split stopped ${SPLIT_TRIES} times (${error.message.slice(0, 300)}).`).catch(() => {});
  log(`#${error.issue} parked — its split stopped ${SPLIT_TRIES} times`);
  return false;
}

// The end of a manager's run: its gestures are applied (replayed from `applied.json` after a stop), the temporary errors
// are kept for later, and a ticket it gave no usable gesture is asked once more, then parked for the supervisor.
type Ended = { dir: string; kind: string; result: string; given?: number[]; end?: { code: number | null; signal: string | null; erreur: string | null } };
// What the supervisor reads when the manager gave nothing usable: its text, or else how the engine ended and the raw stream's tail.
const lastWordsOf = (run: Ended): string =>
  run.result.trim() || `no text; exit ${run.end?.code ?? "none"}, signal ${run.end?.signal ?? "none"}, error: ${run.end?.erreur ?? "none"}; raw output: ${readText(join(run.dir, "stream.jsonl")).trim().slice(-500)}`;
export async function applyManagerEnd(run: Ended, deps: { apply: (actions: ReturnType<typeof parseAgentActions>, resume: Applied | undefined, failed: Map<number, string>, save: (applied: Applied) => void) => Promise<Set<number>>; onTemporary: (failed: Map<number, string>, acted: Set<number>) => Promise<Set<number>>; managerRetry: (given: number[], unusable: number[], result: string) => Promise<unknown>; issues: Map<number, unknown>; log: (line: string) => void }): Promise<void> {
  const file = join(run.dir, "applied.json"), failed = new Map<number, string>();
  const acted = await deps.apply(parseAgentActions(run.result), readApplied(file, deps.log), failed, (applied) => writeState(file, applied));
  const later = await deps.onTemporary(failed, acted);
  // An empty list of actions says "nothing to do": no ticket is unusable.
  const nothing = parseActions(run.result)?.length === 0;
  if (run.given !== undefined) await deps.managerRetry(run.given, nothing ? [] : run.given.filter((one) => !acted.has(one) && !later.has(one) && deps.issues.has(one)), lastWordsOf(run));
}
