import { existsSync, readFileSync } from "node:fs";
import { engineOfRun, type Finished } from "./runs.ts";
import { isClosing } from "../shared/index.ts";
import { recordTokens, type Role } from "./token-ledger.ts";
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
async function writeEngine(run: Finished, labels: readonly string[], act: Act): Promise<void> {
  const next = `engine:${run.engine}`;
  const old = labels.filter((label) => ENGINE.test(label) && label !== next);
  if (labels.includes(next) && old.length === 0) return;
  await act.labels(run.issue as number, [next], old);
}

type Costed = { labels: string[]; title?: string; body?: string };
type Act = { labels: (issue: number, add: string[], remove?: string[]) => Promise<unknown> };
const roleOf = (run: Finished, ticket: Costed | undefined): Role => (run.kind === "cook" && ticket !== undefined && isClosing(ticket) ? "closer" : run.kind);
export async function recordCost(run: Finished, ticket: Costed | undefined, act: Act, ledger: string, log: (line: string) => void): Promise<void> {
  const labels = ticket?.labels;
  try {
    const stream = `${run.dir}/stream.jsonl`;
    const engine = engineOfRun(run.engine);
    const spent = existsSync(stream) ? engine.readQuota(readFileSync(stream, "utf8")) : 0;
    recordTokens(ledger, { run: `${run.started}-${run.name}`, at: Date.now(), role: roleOf(run, ticket), issue: run.issue, engine: engine.id, tokens: spent });
    if (run.issue === null || labels === undefined) return;
    if (run.kind === "cook" && run.engine !== undefined) await writeEngine(run, labels, act);
    if (spent === 0) return;
    const old = labels.filter((label) => SPENT.test(label));
    const next = spentLabel(old.reduce((sum, label) => sum + tokensOfLabel(label), spent));
    if (old.length === 1 && old[0] === next) return;
    await act.labels(run.issue, [next], old.filter((label) => label !== next));
  } catch (error) {
    log(`${run.name} its cost was not written — ${(error as Error).message}`);
  }
}
