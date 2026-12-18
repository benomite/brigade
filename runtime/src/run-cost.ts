// A ticket's cost, kept on the ticket itself: the tokens its agents spent, as one `spent:<n>` label that the app reads
// with the labels it already has (as `try:N`). Counted: input, output and cache writes of each turn; cache reads are not
// (most of a long run, a tenth of the cost). Each finished run adds to the label, rounded (two figures), so the labels stay
// few; a total is a fair size, not a bill. Best effort: a cost that cannot be written costs nothing.
import { existsSync, readFileSync } from "node:fs";
import { engineOfRun, type Finished } from "./kitchen/runs.ts";
const SPENT = /^spent:(\d+(?:\.\d)?)([km])$/;

// `spent:340k`, `spent:1.2m`: whole thousands under 100k, ten thousands under a million, tenths of a million above.
export function spentLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `spent:${(Math.round(tokens / 100_000) / 10).toFixed(1)}m`;
  const step = tokens >= 100_000 ? 10_000 : 1000;
  const thousands = Math.max(1, Math.round(tokens / step) * (step / 1000));
  return thousands >= 1000 ? "spent:1.0m" : `spent:${thousands}k`;
}
export const tokensOfLabel = (label: string): number => {
  const found = SPENT.exec(label);
  return found === null ? 0 : Math.round(Number(found[1]) * (found[2] === "m" ? 1_000_000 : 1000));
};

const ENGINE = /^engine:/;
// `engine:codex`: the engine that cooked the ticket, read by its sheet; a run with no engine in its record writes none.
async function writeEngine(run: Finished, labels: readonly string[], act: Act): Promise<void> {
  const next = `engine:${run.engine}`;
  const old = labels.filter((label) => ENGINE.test(label) && label !== next);
  if (labels.includes(next) && old.length === 0) return;
  await act.labels(run.issue as number, [next], old);
}

type Act = { labels: (issue: number, add: string[], remove?: string[]) => Promise<unknown> };
// Adds a finished run's tokens to its ticket's label, when the run spent any.
export async function recordCost(run: Finished, labels: readonly string[] | undefined, act: Act, log: (line: string) => void): Promise<void> {
  if (run.issue === null || labels === undefined) return;
  try {
    const stream = `${run.dir}/stream.jsonl`;
    const spent = existsSync(stream) ? engineOfRun(run.engine).readQuota(readFileSync(stream, "utf8")) : 0;
    if (run.kind === "cook" && run.engine !== undefined) await writeEngine(run, labels, act);
    if (spent === 0) return;
    const old = labels.filter((label) => SPENT.test(label));
    const next = spentLabel(old.reduce((sum, label) => sum + tokensOfLabel(label), spent));
    if (old.length === 1 && old[0] === next) return;
    await act.labels(run.issue, [next], old.filter((label) => label !== next));
  } catch (error) {
    log(`#${run.issue} its cost was not written — ${(error as Error).message}`);
  }
}
