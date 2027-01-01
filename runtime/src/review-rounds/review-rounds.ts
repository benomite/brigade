import { triesOf, TRIES_MAX, type Issue, type Verdict } from "../kitchen/index.ts";
import { REFUSED } from "../shared/index.ts";

const LAST_TRY_MERGES = "The pass refused this delivery at its last try: it goes back to no cook and goes on to its merge, its gates and CI green. The pass's remaining remarks, kept here for a later ticket:\n\n";

export function reviewOutcome(issue: Issue, verdict: Verdict | null, leg: string | null): { back: string | null; remarks: string | null } {
  if (verdict?.merge === true) return { back: null, remarks: null };
  if (verdict !== null && leg === null && triesOf(issue.labels) + 1 >= TRIES_MAX) return { back: null, remarks: `${LAST_TRY_MERGES}${verdict.reason}` };
  return { back: `${REFUSED}${verdict === null ? "it gave no verdict" : verdict.reason}`, remarks: null };
}
