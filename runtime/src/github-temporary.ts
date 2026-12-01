// A temporary GitHub error while the kitchen applies an agent's gesture is retried later, never parked for the chef (#5135).
import { LABELS } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
// The rule: the ticket's agent is simply called again (the gesture did not happen, so its ticket comes back to it), and the
// error counts for nothing on the ticket (no `try:` label). After this many in a row on one ticket, the supervisor looks.
export const TEMPORARY_LIMIT = 3;
const TEMPORARY = /something went wrong while executing your query|HTTP 5\d\d|\b50[0234]\b|bad gateway|service unavailable|gateway time-?out|rate limit|abuse detection|ECONNRESET|ETIMEDOUT|EAI_AGAIN|timed? ?out/i;
export const isTemporary = (error: unknown): boolean => TEMPORARY.test((error as Error)?.message ?? String(error));
// Takes the temporary errors of one answer (ticket → message) and the tickets it did act on; says which tickets to leave alone this turn.
export function temporaryErrors(context: { act: Gestures; log: (line: string) => void }) {
  const counts = new Map<number, number>();
  return async (failed: Map<number, string>, acted: Set<number>): Promise<Set<number>> => {
    for (const n of acted) counts.delete(n);
    for (const [n, message] of failed) {
      const count = (counts.get(n) ?? 0) + 1;
      counts.set(n, count);
      if (count < TEMPORARY_LIMIT) { context.log(`#${n} GitHub answered with a temporary error, retried later (${count}/${TEMPORARY_LIMIT}) — ${message}`); continue; }
      await context.act.labels(n, [LABELS.parked]);
      await context.act.comment(n, `Parked for the supervisor: GitHub answered with a temporary error ${count} times in a row while the kitchen applied an agent's gesture. Last error: ${message}`);
      counts.delete(n);
      context.log(`#${n} parked for the supervisor — GitHub's temporary error: ${message}`);
    }
    return new Set(failed.keys());
  };
}
