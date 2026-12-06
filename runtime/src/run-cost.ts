// A ticket's cost, kept on the ticket itself (#4046): the tokens its agents spent, as one `spent:<n>` label that the app reads
// with the labels it already has (as `try:N`). Counted: input, output and cache writes of each turn of a run; cache reads are
// not (they are most of a long run and cost a tenth). Each finished run adds to the label, which is rounded (two figures), so
// the repository's labels stay few; a total is a fair size, not a bill. Best effort: a cost that cannot be written costs nothing.
import { existsSync, readFileSync } from "node:fs";
import type { Finished } from "./kitchen/runs.ts";

type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number };
const SPENT = /^spent:(\d+(?:\.\d)?)([km])$/;

// The tokens one run's stream spent: the `usage` of each `result` event.
export function tokensOfStream(stream: string): number {
  let total = 0;
  for (const line of stream.split("\n")) {
    try {
      const event = JSON.parse(line) as { type?: string; usage?: Usage };
      if (event.type === "result" && event.usage !== undefined) total += (event.usage.input_tokens ?? 0) + (event.usage.output_tokens ?? 0) + (event.usage.cache_creation_input_tokens ?? 0);
    } catch {}
  }
  return total;
}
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

type Act = { labels: (issue: number, add: string[], remove?: string[]) => Promise<unknown> };
// Adds a finished run's tokens to its ticket's label, when the run spent any.
export async function recordCost(run: Finished, labels: readonly string[] | undefined, act: Act, log: (line: string) => void): Promise<void> {
  if (run.issue === null || labels === undefined) return;
  try {
    const stream = `${run.dir}/stream.jsonl`;
    const spent = existsSync(stream) ? tokensOfStream(readFileSync(stream, "utf8")) : 0;
    if (spent === 0) return;
    const old = labels.filter((label) => SPENT.test(label));
    const next = spentLabel(old.reduce((sum, label) => sum + tokensOfLabel(label), spent));
    if (old.length === 1 && old[0] === next) return;
    await act.labels(run.issue, [next], old.filter((label) => label !== next));
  } catch (error) {
    log(`#${run.issue} its cost was not written — ${(error as Error).message}`);
  }
}
