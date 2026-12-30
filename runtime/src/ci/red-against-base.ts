import { join } from "node:path";
import { readState, writeState, LABELS } from "../shared/index.ts";
import { repairTitle, epicBranch } from "../epics/index.ts";
import { SILENCE_MS, type Issue, type PullRequest, type Gestures } from "../kitchen/index.ts";
import { branchOf } from "../code-host/index.ts";
export const RED_BASE_MAX_MS = 30 * 60_000;
type Wait = { since?: number; said: string; red?: number };
type Context = { act: Gestures; state: string; base: string; now: () => number; baseFor: (issue: Issue) => string; mergeIn: (issue: number, target: string, branch: string) => Promise<void>; log: (line: string) => void };
const repairs = (issue: Issue, target: string, base: string) => (issue.epic !== undefined && issue.title === repairTitle(issue.epic) && target === epicBranch(issue.epic)) || (issue.labels.includes("repair-main") && target === base);
export function redAgainstBase({ act, state, base, now, baseFor, mergeIn, log }: Context) {
  const failingOn = (ref: number | string) => act.failedLogs(ref).then((logs) => logs.filter((one) => one.unlogged || one.log.trim() !== "").flatMap((one) => {
    if (one.unlogged) return [one.name];
    const named = [...one.log.matchAll(/✖ (.+?) \(\d+(?:\.\d+)?ms\)$/gm)].map((found) => found[1] as string);
    if (named.length === 0 && typeof ref === "string") throw new Error(`no test named in ${one.name}`);
    return named.length > 0 ? named : [one.name];
  })).catch(() => null);
  const waitsFile = join(state, "base-waits.json");
  return async function againstBase(issue: Issue, pr: PullRequest): Promise<string[] | null> {
    const waits = readState<Record<number, Wait>>(waitsFile, {}, log);
    const keep = (entry?: Wait) => writeState(waitsFile, { ...waits, [issue.number]: entry });
    const target = baseFor(issue);
    if (repairs(issue, target, base)) return keep(), (await failingOn(pr.number)) ?? [];
    const theirs = await failingOn(target), ours = (await failingOn(pr.number)) ?? [], wait = waits[issue.number];
    if (theirs === null) {
      const since = pr.redAt ?? (wait?.since || now()), late = now() - since >= SILENCE_MS;
      try { keep(late ? undefined : { said: "", ...wait, since }); } catch { }
      return late ? [] : null;
    }
    if (theirs.length === 0 && wait?.said) {
      const branch = issue.labels.includes(LABELS.epic) ? epicBranch(issue.number) : pr.branch ?? branchOf(issue.number);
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
