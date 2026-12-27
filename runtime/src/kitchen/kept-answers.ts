import { existsSync } from "node:fs";
import { join } from "node:path";
import { readState, writeState } from "../shared/index.ts";
import { inert } from "../design/index.ts";
import { isParked, LABELS, type Issue, type PullRequest } from "./decide.ts";
import type { Gestures } from "./gestures.ts";
import type { Run } from "./runs.ts";
import { isTemporary, TEMPORARY_LIMIT } from "./host-temporary.ts";

type Log = { done: Array<{ key: string; result?: unknown }>; tried: string[]; errors: number; parked: boolean; said?: boolean };
const WRITES = ["labels", "close", "appendToBody", "comment", "open", "openPr", "merge"] as const;
const fileOf = (run: Run) => join(run.dir, "gestures.json");
export const unlessTemporary = <T>(otherwise: (error: Error) => T) => (error: Error): T => { if (isTemporary(error)) throw error; return otherwise(error); };

export function keptAnswers(context: { act: Gestures; log: (line: string) => void }) {
  const real = context.act;
  let now: { run: Run; journal: Log; used: Map<string, number> } | null = null;
  const read = (run: Run) => readState<Log | null>(fileOf(run), null, context.log);
  const save = (run: Run, log: Log) => existsSync(run.dir) && writeState(fileOf(run), log);
  const landed = async (name: string, args: unknown[]): Promise<boolean> => {
    if (name === "merge") return real.isMerged(args[0] as number);
    if (name !== "comment" && name !== "close") return false;
    const text = `${inert(args[1] as string)}${name === "comment" ? ((args[2] as string | undefined) ?? "") : ""}`.trim();
    return (await real.comments(args[0] as number)).slice(-10).some((one) => one.body.trim() === text);
  };
  const journaled = (name: (typeof WRITES)[number]) => async (...args: unknown[]) => {
    const call = () => (real[name] as (...all: unknown[]) => Promise<unknown>)(...args);
    if (now === null) return call();
    const { run, journal: log, used } = now, key = JSON.stringify([name, ...args]), nth = used.get(key) ?? 0;
    used.set(key, nth + 1);
    const done = log.done.filter((one) => one.key === key);
    if (nth < done.length) return done[nth]?.result;
    let result: unknown;
    if (!(log.tried.includes(key) && (await landed(name, args)))) {
      try { result = await call(); } catch (error) {
        if (isTemporary(error) && !log.tried.includes(key)) { log.tried.push(key); save(run, log); }
        throw error;
      }
    }
    log.done.push({ key, result });
    save(run, log);
    return result;
  };
  const act: Gestures = { ...real, ...Object.fromEntries(WRITES.map((name) => [name, journaled(name)])) };

  async function apply(run: Run, issue: Issue | undefined, answer: () => Promise<void>): Promise<boolean> {
    const log: Log = read(run) ?? { done: [], tried: [], errors: 0, parked: false };
    if (log.parked && issue !== undefined && isParked(issue)) return run.kind === "pass" && issue.labels.includes(LABELS.inPass) && issue.labels.some((label) => label.startsWith(`${LABELS.parked}:`));
    if (log.parked) Object.assign(log, { parked: false, said: false, errors: 0 });
    now = { run, journal: log, used: new Map() };
    try {
      const closings = issue === undefined ? log.tried.filter((key) => key.startsWith('["close",') && !log.done.some((one) => one.key === key)) : [];
      for (const key of closings) await act.close(...(JSON.parse(key) as [string, number, string, string]).slice(1) as [number, string, string]);
      await answer();
      return true;
    } catch (error) {
      if (!isTemporary(error) || run.issue === null) throw error;
      const n = run.issue, message = (error as Error).message;
      log.errors += 1;
      context.log(`#${n} the code host answered with a temporary error while the kitchen applied its ${run.kind}'s answer: kept, applied again later (${log.errors}/${TEMPORARY_LIMIT}) — ${message}`);
      if (log.errors < TEMPORARY_LIMIT) return false;
      now = null;
      if (log.said !== true) await real.comment(n, `Parked for the supervisor: The code host answered with a temporary error ${log.errors} times in a row while the kitchen applied its ${run.kind}'s answer. The answer is kept: once unparked, the kitchen applies it again, with no agent and no try. Last error: ${message}`).then(() => (log.said = true), () => {});
      if (log.said === true) await real.labels(n, [LABELS.parked]).then(() => Object.assign(log, { parked: true, errors: 0 }), () => {});
      if (log.parked) context.log(`#${n} parked for the supervisor — the code host's temporary error, its ${run.kind}'s answer kept: ${message}`);
      return false;
    } finally {
      now = null;
      save(run, log);
    }
  }

  return {
    act,
    apply,
    merged: (run: Run): PullRequest | undefined => {
      const key = [...(read(run)?.done.map((one) => one.key) ?? []), ...(read(run)?.tried ?? [])].find((one) => one.startsWith('["merge",'));
      const [, number, head] = key === undefined ? [] : (JSON.parse(key) as [string, number, string]);
      return number === undefined || run.issue === null ? undefined : { number, issue: run.issue, head, checks: "success", failing: [], conflicting: false };
    },
    held: (run: Run): boolean => read(run)?.parked === true,
  };
}
