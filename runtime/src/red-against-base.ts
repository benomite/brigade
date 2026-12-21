// A red CI read against its base's: the tests only the ticket fails go back to a cook; when every one also fails on the base, the ticket waits for the base with no try counted (`base-waits.json`), and for an unread base result 5 minutes at most from the red CI's end (`redAt`), which no later comment can extend (#6139).
// The ticket that repairs that base never waits for itself: its red CI goes back to a cook and counts a try.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "./read-json.ts";
import { repairTitle } from "./epic-ci.ts";
import { epicBranch } from "./epics.ts";
import { LABELS, SILENCE_MS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import { branchOf } from "./code-host/github/github.ts";
import { type Gestures } from "./kitchen/github.ts";
export const RED_BASE_MAX_MS = 30 * 60_000; // past this, a ticket waiting for a red base is parked for the supervisor
type Wait = { since?: number; said: string; red?: number };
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
  // The tests only the ticket fails (none: as today), or `null` to wait (no try counted).
  return async function againstBase(issue: Issue, pr: PullRequest): Promise<string[] | null> {
    const waits = readJson<Record<number, Wait>>(waitsFile, {});
    const keep = (entry?: Wait) => writeFileSync(waitsFile, JSON.stringify({ ...waits, [issue.number]: entry }));
    const target = baseFor(issue);
    if (repairs(issue, target, base)) return keep(), (await failingOn(pr.number)) ?? [];
    const theirs = await failingOn(target), ours = (await failingOn(pr.number)) ?? [], wait = waits[issue.number];
    if (theirs === null) {
      // Counted from when the CI went red (a red with no time read: from the first turn that saw it); a full disk cannot reset it.
      const since = pr.redAt ?? (wait?.since || now());
      if (now() - since < SILENCE_MS) return pr.redAt === undefined ? keep({ said: "", ...wait, since }) : undefined, null;
      try { keep(); } catch { /* a state disk refusing writes holds no ticket back */ }
      return [];
    }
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
    if (now() - red >= RED_BASE_MAX_MS) return await act.comment(issue.number, `Parked for the supervisor: the CI has been red for ${Math.round((now() - red) / 60_000)} minutes only on tests that also fail on ${target} (${ours.slice(0, 5).join(", ")}), and ${target} has not been repaired in that time: no cook can fix it from this ticket.`), await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]), keep(), null;
    return keep({ said: ours.join(), red }), null;
  };
}
