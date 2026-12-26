import { join } from "node:path";
import { readText, readState, writeState, LABELS } from "../shared/index.ts";
import { parseActions, parseAgentActions, type Applied, type Gestures } from "../kitchen/index.ts";
import type { SplitStopped } from "./split.ts";

const SPLIT_TRIES = 5;

export const readApplied = (file: string, log: (line: string) => void) => readState<Applied | undefined>(file, undefined, log);

export async function replayStoppedSplit(dir: string, error: SplitStopped, { act, log }: { act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void }): Promise<boolean> {
  const file = join(dir, "applied.json"), applied = readApplied(file, log) ?? { done: 0, acted: [], tries: 0 };
  applied.tries += 1; writeState(file, applied);
  if (applied.tries < SPLIT_TRIES) return true;
  await act.labels(error.issue, [LABELS.parked]).catch(() => {}); await act.comment(error.issue, `The kitchen's manager: Parked: its split stopped ${SPLIT_TRIES} times (${error.message.slice(0, 300)}).`).catch(() => {});
  log(`#${error.issue} parked — its split stopped ${SPLIT_TRIES} times`);
  return false;
}

type Ended = { dir: string; kind: string; result: string; given?: number[]; end?: { code: number | null; signal: string | null; erreur: string | null } };
const lastWordsOf = (run: Ended): string =>
  run.result.trim() || `no text; exit ${run.end?.code ?? "none"}, signal ${run.end?.signal ?? "none"}, error: ${run.end?.erreur ?? "none"}; raw output: ${readText(join(run.dir, "stream.jsonl")).trim().slice(-500)}`;
export async function applyManagerEnd(run: Ended, deps: { apply: (actions: ReturnType<typeof parseAgentActions>, resume: Applied | undefined, failed: Map<number, string>, save: (applied: Applied) => void) => Promise<Set<number>>; onTemporary: (failed: Map<number, string>, acted: Set<number>) => Promise<Set<number>>; managerRetry: (given: number[], unusable: number[], result: string) => Promise<unknown>; issues: Map<number, unknown>; log: (line: string) => void }): Promise<void> {
  const file = join(run.dir, "applied.json"), failed = new Map<number, string>();
  const acted = await deps.apply(parseAgentActions(run.result), readApplied(file, deps.log), failed, (applied) => writeState(file, applied));
  const later = await deps.onTemporary(failed, acted);
  const nothing = parseActions(run.result)?.length === 0;
  if (run.given !== undefined) await deps.managerRetry(run.given, nothing ? [] : run.given.filter((one) => !acted.has(one) && !later.has(one) && deps.issues.has(one)), lastWordsOf(run));
}
