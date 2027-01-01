import { engineOfRun, type Finished } from "./runs.ts";
import { recordRunTokens, type Ticket } from "../tokens/index.ts";
const SPENT = /^spent:(\d+(?:\.\d)?)([km])$/;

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
const LABEL_LIMIT = 50;
const engineLabel = (run: Finished): string => (run.model === undefined ? `engine:${run.engine}` : `engine:${run.engine}:${run.model}`).slice(0, LABEL_LIMIT);
async function writeEngine(run: Finished, labels: readonly string[], act: Act): Promise<void> {
  const next = engineLabel(run);
  const old = labels.filter((label) => ENGINE.test(label) && label !== next);
  if (labels.includes(next) && old.length === 0) return;
  await act.labels(run.issue as number, [next], old);
}

type Act = { labels: (issue: number, add: string[], remove?: string[]) => Promise<unknown> };
export async function recordCost(run: Finished, ticket: Ticket | undefined, act: Act, state: string, log: (line: string) => void): Promise<void> {
  try {
    const spent = recordRunTokens(state, run, ticket, engineOfRun(run.engine));
    if (run.issue === null || ticket === undefined) return;
    if (run.kind === "cook" && run.engine !== undefined) await writeEngine(run, ticket.labels, act);
    if (spent === 0) return;
    const old = ticket.labels.filter((label) => SPENT.test(label));
    const next = spentLabel(old.reduce((sum, label) => sum + tokensOfLabel(label), spent));
    if (old.length === 1 && old[0] === next) return;
    await act.labels(run.issue, [next], old.filter((label) => label !== next));
  } catch (error) {
    log(`${run.name} its cost was not written — ${(error as Error).message}`);
  }
}
