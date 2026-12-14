// A red CI read against its base's: the tests only the ticket fails go back to a cook; when every failing test
// also fails on the base, the ticket waits for the base with no try counted. The waits live in `base-waits.json`. The ticket
// that repairs that base never waits for itself: its red CI goes back to a cook and counts a try, as any other.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repairTitle } from "./epic-ci.ts";
import { epicBranch } from "./epics.ts";
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import { branchOf, type Gestures } from "./kitchen/github.ts";

const BASE_WAIT_MS = 15 * 60_000;
// A ticket never waits for a red base for ever: past this, it is parked for the supervisor with the failing tests (#5708).
export const RED_BASE_MAX_MS = 2 * 60 * 60_000;
type Wait = { since: number; said: string; red?: number };
type Context = { act: Gestures; state: string; base: string; now: () => number; baseFor: (issue: Issue) => string; mergeIn: (issue: number, target: string, branch: string) => Promise<void> };

// Whether `issue` repairs the branch `target`: the repair ticket of its epic's red branch, or a `repair-main` one on the base.
const repairs = (issue: Issue, target: string, base: string) => (issue.epic !== undefined && issue.title === repairTitle(issue.epic) && target === epicBranch(issue.epic)) || (issue.labels.includes("repair-main") && target === base);

export function redAgainstBase({ act, state, base, now, baseFor, mergeIn }: Context) {
  // The tests a ref's CI fails (`null`: its result is missing, unfinished or unreadable). A failing job that names no test counts as one test, unless it is the base's; a part with an empty log (cancelled by `fail-fast`) counts for none.
  const failingOn = (ref: number | string) => act.failedLogs(ref, Infinity, Infinity).then((logs) => logs.filter((one) => one.log.trim() !== "").flatMap((one) => {
    const named = [...one.log.matchAll(/✖ (.+?) \(\d+(?:\.\d+)?ms\)$/gm)].map((found) => found[1] as string);
    if (named.length === 0 && typeof ref === "string") throw new Error(`no test named in ${one.name}`);
    return named.length > 0 ? named : [one.name];
  })).catch(() => null);
  const waitsFile = join(state, "base-waits.json");
  // A red CI read against its base's: the tests only the ticket fails (none: as today), or `null` to wait (no try counted).
  return async function againstBase(issue: Issue, pr: PullRequest): Promise<string[] | null> {
    const waits = (existsSync(waitsFile) ? JSON.parse(readFileSync(waitsFile, "utf8")) : {}) as Record<number, Wait>;
    const keep = (entry?: Wait) => writeFileSync(waitsFile, JSON.stringify({ ...waits, [issue.number]: entry }));
    if (repairs(issue, baseFor(issue), base)) return keep(), (await failingOn(pr.number)) ?? [];
    const target = baseFor(issue), theirs = await failingOn(target), ours = (await failingOn(pr.number)) ?? [], wait = waits[issue.number];
    if (theirs === null) return (late => (keep(late ? undefined : { said: "", ...wait, since: wait?.since || now() }), late ? [] : null))(now() - (wait?.since || now()) >= BASE_WAIT_MS);
    if (theirs.length === 0 && wait?.said) {
      // The base is green: the ticket takes it in and its CI runs again, no try counted. A conflict is left to its own turn.
      const branch = issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : branchOf(issue.number);
      await mergeIn(issue.number, target, branch);
      return keep(), null;
    }
    const only = ours.filter((name) => !theirs.includes(name));
    if (ours.length === 0 || only.length > 0) return keep(), only;
    if (wait?.said !== ours.join()) await act.comment(issue.number, `The CI is red, but every failing test also fails on ${target}: ${ours.slice(0, 5).join(", ")}. No try is counted and no cook is sent: it waits for ${target} to be repaired.`);
    const red = wait?.red ?? now();
    if (now() - red >= RED_BASE_MAX_MS) {
      await act.comment(issue.number, `Parked for the supervisor: the CI has been red for ${Math.round((now() - red) / 60_000)} minutes only on tests that also fail on ${target} (${ours.slice(0, 5).join(", ")}), and ${target} has not been repaired in that time: no cook can fix it from this ticket.`);
      await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
      return keep(), null;
    }
    return keep({ since: 0, said: ours.join(), red }), null;
  };
}
