// An agent whose real final answer cannot be told from the stream is asked again, in the same session, for that answer
// only (#5003): nothing is delivered or refused, and no try is lost. After `ASKS_MAX` asks the ticket is parked for the supervisor (#5087).
import { LABELS } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import { forget, startRun, type Finished, type Kind, type Launch } from "./kitchen/runs.ts";
export const ASKS_MAX = 2;
const FINAL_ONLY = "Reply with your final answer only, as you would have given it at the end of your work: no new work, no command, no comment on any notification.";
export async function askAgain(run: Finished, session: string, where: { runs: string; act: Gestures; log: (line: string) => void; launch: (input: string, session: string) => Launch }): Promise<void> {
  const asked = run.asked ?? 0;
  if (asked < ASKS_MAX) {
    startRun(where.runs, { kind: run.kind as Kind, issue: run.issue, pr: run.pr, worktree: run.worktree, ...(run.given === undefined ? {} : { given: run.given }), asked: asked + 1 }, where.launch(FINAL_ONLY, session));
    return where.log(`${run.name}: its final answer is unclear, asked again (${asked + 1}/${ASKS_MAX})`);
  }
  if (run.issue !== null) {
    await where.act.labels(run.issue, [LABELS.parked], [LABELS.taken, LABELS.inPass]);
    await where.act.comment(run.issue, `Parked for the supervisor: the kitchen could not tell the final answer of its ${run.kind}, even asked again. Nothing was delivered or refused.`);
  }
  where.log(`${run.name}: its final answer stayed unclear after ${ASKS_MAX} asks`);
  forget(run);
}
