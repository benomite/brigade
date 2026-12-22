// A pass that ended and whose answer is still not applied long after (kept on GitHub's errors, or a git that keeps stopping at its
// limit) holds its ticket out of the pass: it counts as a pass at work, so no other is launched. After this long it is dropped and the
// pass judges the green delivery again. Never one parked for the supervisor (it waits for its unpark) or one whose pull request is no longer open (merged).
import { statSync } from "node:fs";
import { join } from "node:path";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Run } from "./kitchen/runs.ts";

export const STALE_PASS_MS = 2 * 60 * 60_000;
export const stalePass = (run: Run, issue: Issue | undefined, open: boolean, held: (run: Run) => boolean, now: number): boolean => {
  if (run.kind !== "pass" || issue === undefined || !issue.labels.includes(LABELS.inPass) || !open || held(run)) return false;
  let endedAt = run.started;
  try { endedAt = statSync(join(run.dir, "end.json")).mtimeMs; } catch { /* a relay gone has no end: it is as old as its start */ }
  return now - endedAt >= STALE_PASS_MS;
};
