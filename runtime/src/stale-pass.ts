// A run that ended and whose answer is not used: it is dropped, and its ticket served again. Its age counts from the station's last return from a sleep or a lost network at the earliest (#6278).
// A pass whose answer is still not applied long after (kept on GitHub's errors, or a git that keeps stopping at its
// limit) holds its ticket out of the pass: it counts as a pass at work, so no other is launched. After this long it is dropped and the
// pass judges the green delivery again. Never one parked for the supervisor (it waits for its unpark) or one whose pull request is no longer open (merged).
import { statSync } from "node:fs";
import { join } from "node:path";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Finished, Run } from "./kitchen/runs.ts";
import { awakeSince, station } from "./station-pause.ts";

export const STALE_PASS_MS = 2 * 60 * 60_000;
// Why the run is dropped, else null.
export async function droppedRun(run: Finished, issue: Issue | undefined, open: boolean, held: (run: Run) => boolean, now: number): Promise<string | null> {
  if (held(run)) return null;
  // A cook or a pass that failed while the station slept or had no network says nothing of its ticket: no try is counted, and its ticket is taken or judged again (#6278).
  if (run.kind !== "manager" && run.kind !== "supervisor" && (run.end.code !== 0 || run.end.erreur !== null) && (await station.paused(run.started))) return `ended in failure while the station slept or had no network: dropped, no try counted, its ticket is ${run.kind === "cook" ? "taken" : "judged"} again`;
  if (run.kind !== "pass" || issue === undefined || !issue.labels.includes(LABELS.inPass) || !open) return null;
  let endedAt = run.started;
  try { endedAt = statSync(join(run.dir, "end.json")).mtimeMs; } catch { /* a relay gone has no end: it is as old as its start */ }
  return awakeSince(endedAt, now) >= STALE_PASS_MS ? "ended over 2 hours ago and its answer is still not applied: dropped, the pass judges its delivery again" : null;
}
