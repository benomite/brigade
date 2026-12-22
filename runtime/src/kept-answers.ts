// A cook's or the pass's answer that a temporary GitHub error stopped partway is kept with its run and applied again at the
// next turn. Every gesture done is written in the run's `gestures.json` as it lands, and the replay skips it: no comment,
// try, pull request or merge is made twice. A comment or a closing GitHub did but answered with an error is found among
// the ticket's comments, a merge by its pull request's state (a merge stands for its pull request, so the replay reaches
// what came after it). After TEMPORARY_LIMIT turns in a row, the ticket is parked for the supervisor, never for the chef,
// and counts no try: the answer stays kept, holds its ticket without holding a place, and is applied again once unparked.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "./read-json.ts";
import { inert } from "./chef-approval.ts";
import { isParked, LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Run } from "./kitchen/runs.ts";
import { isTemporary, TEMPORARY_LIMIT } from "./github-temporary.ts";

// `tried`: gestures a temporary error stopped, that GitHub may have done anyway. `said`: the parking comment is posted.
type Journal = { done: Array<{ key: string; result?: unknown }>; tried: string[]; errors: number; parked: boolean; said?: boolean };
const WRITES = ["labels", "close", "appendToBody", "comment", "open", "openPr", "merge"] as const;
const fileOf = (run: Run) => join(run.dir, "gestures.json");
const read = (run: Run) => readJson<Journal | null>(fileOf(run), null);
// A gesture that may fail for a while: a temporary error is thrown again, to keep the answer; any other goes to `otherwise`.
export const unlessTemporary = <T>(otherwise: (error: Error) => T) => (error: Error): T => { if (isTemporary(error)) throw error; return otherwise(error); };

export function keptAnswers(context: { act: Gestures; log: (line: string) => void }) {
  const real = context.act;
  let now: { run: Run; journal: Journal; used: Map<string, number> } | null = null;
  const save = (run: Run, journal: Journal) => existsSync(run.dir) && writeFileSync(fileOf(run), JSON.stringify(journal));
  // A gesture GitHub did before answering with an error: a comment it posted, a closing it commented, a pull request it merged.
  const landed = async (name: string, args: unknown[]): Promise<boolean> => {
    if (name === "merge") return real.isMerged(args[0] as number);
    if (name !== "comment" && name !== "close") return false;
    const text = `${inert(args[1] as string)}${name === "comment" ? ((args[2] as string | undefined) ?? "") : ""}`.trim();
    return (await real.comments(args[0] as number)).slice(-10).some((one) => one.body.trim() === text);
  };
  const journaled = (name: (typeof WRITES)[number]) => async (...args: unknown[]) => {
    const call = () => (real[name] as (...all: unknown[]) => Promise<unknown>)(...args);
    if (now === null) return call();
    const { run, journal, used } = now, key = JSON.stringify([name, ...args]), nth = used.get(key) ?? 0;
    used.set(key, nth + 1);
    const done = journal.done.filter((one) => one.key === key);
    if (nth < done.length) return done[nth]?.result;
    let result: unknown;
    if (!(journal.tried.includes(key) && (await landed(name, args)))) {
      try { result = await call(); } catch (error) {
        if (isTemporary(error) && !journal.tried.includes(key)) { journal.tried.push(key); save(run, journal); }
        throw error;
      }
    }
    journal.done.push({ key, result });
    save(run, journal);
    return result;
  };
  const act: Gestures = { ...real, ...Object.fromEntries(WRITES.map((name) => [name, journaled(name)])) };

  // Applies a finished cook's or pass's answer: true once it is applied (the run is forgotten), false while it is kept.
  async function apply(run: Run, issue: Issue | undefined, answer: () => Promise<void>): Promise<boolean> {
    const journal: Journal = read(run) ?? { done: [], tried: [], errors: 0, parked: false };
    // Parked by the kitchen's own `parked`: kept. A pass's answer is dropped, the pass judging the delivery again, only once the supervisor acted with another parked label (#6185).
    if (journal.parked && issue !== undefined && isParked(issue)) return run.kind === "pass" && issue.labels.includes(LABELS.inPass) && issue.labels.some((label) => label !== LABELS.parked && isParked({ ...issue, labels: [label] }));
    if (journal.parked) Object.assign(journal, { parked: false, said: false, errors: 0 });
    now = { run, journal, used: new Map() };
    try {
      // A ticket closed by a closing GitHub answered with an error may miss only its comment: closing it again posts it.
      const closings = issue === undefined ? journal.tried.filter((key) => key.startsWith('["close",') && !journal.done.some((one) => one.key === key)) : [];
      for (const key of closings) await act.close(...(JSON.parse(key) as [string, number, string, string]).slice(1) as [number, string, string]);
      await answer();
      return true;
    } catch (error) {
      if (!isTemporary(error) || run.issue === null) throw error;
      const n = run.issue, message = (error as Error).message;
      journal.errors += 1;
      context.log(`#${n} GitHub answered with a temporary error while the kitchen applied its ${run.kind}'s answer: kept, applied again later (${journal.errors}/${TEMPORARY_LIMIT}) — ${message}`);
      if (journal.errors < TEMPORARY_LIMIT) return false;
      now = null;
      // The reason first, then the label: a ticket parked by the kitchen always says why.
      if (journal.said !== true) await real.comment(n, `Parked for the supervisor: GitHub answered with a temporary error ${journal.errors} times in a row while the kitchen applied its ${run.kind}'s answer. The answer is kept: once unparked, the kitchen applies it again, with no agent and no try. Last error: ${message}`).then(() => (journal.said = true), () => {});
      if (journal.said === true) await real.labels(n, [LABELS.parked]).then(() => Object.assign(journal, { parked: true, errors: 0 }), () => {});
      if (journal.parked) context.log(`#${n} parked for the supervisor — GitHub's temporary error, its ${run.kind}'s answer kept: ${message}`);
      return false;
    } finally {
      now = null;
      save(run, journal);
    }
  }

  return {
    act,
    apply,
    // The pull request a kept answer merged, or tried to: the replay goes on after the merge, which it does not do again.
    merged: (run: Run): PullRequest | undefined => {
      const key = [...(read(run)?.done.map((one) => one.key) ?? []), ...(read(run)?.tried ?? [])].find((one) => one.startsWith('["merge",'));
      const [, number, head] = key === undefined ? [] : (JSON.parse(key) as [string, number, string]);
      return number === undefined || run.issue === null ? undefined : { number, issue: run.issue, head, checks: "success", failing: [], conflicting: false };
    },
    // A kept answer parked for the supervisor holds its ticket (no cook, no review) but no place.
    held: (run: Run): boolean => read(run)?.parked === true,
  };
}
