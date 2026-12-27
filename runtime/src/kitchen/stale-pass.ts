import { statSync } from "node:fs";
import { join } from "node:path";
import { LABELS, type Issue } from "./decide.ts";
import type { Finished, Run } from "./runs.ts";
import { awakeSince, station } from "../supervision/index.ts";

export const STALE_PASS_MS = 2 * 60 * 60_000;
export async function droppedRun(run: Finished, issue: Issue | undefined, open: boolean, held: (run: Run) => boolean, now: number): Promise<string | null> {
  if (held(run)) return null;
  if (run.kind !== "manager" && run.kind !== "supervisor" && (run.end.code !== 0 || run.end.erreur !== null) && (await station.paused(run.started))) return `ended in failure while the station slept or had no network: dropped, no try counted, its ticket is ${run.kind === "cook" ? "taken" : "judged"} again`;
  if (run.kind !== "pass" || issue === undefined || !issue.labels.includes(LABELS.inPass) || !open) return null;
  let endedAt = run.started;
  try { endedAt = statSync(join(run.dir, "end.json")).mtimeMs; } catch { }
  return awakeSince(endedAt, now) >= STALE_PASS_MS ? "ended over 2 hours ago and its answer is still not applied: dropped, the pass judges its delivery again" : null;
}
