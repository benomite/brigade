import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineOfRun, forget, listRuns, startRun, type Finished, type Launch, type Run } from "../kitchen/index.ts";
import { LABELS, readText } from "../shared/index.ts";
import { recordRunTokens } from "../tokens/index.ts";

export const WRITER_TIMEOUT_MS = 20 * 60_000;

type Served = { number: number; labels: string[]; trusted: boolean; bodyDigest?: string };

export function scenarioKeeper({ state, now, log, launch }: { state: string; now: () => number; log: (line: string) => void; launch: (ticket: number) => Promise<Launch> }) {
  const dir = join(state, "scenarios"), runs = join(state, "scenario-runs");
  const scenariosOf = (ticket: number) => join(dir, `${ticket}.md`);
  const sourceOf = (ticket: number) => join(dir, `${ticket}.source`);
  const told = new Set<string>();
  const tell = (line: string) => told.has(line) || (told.add(line), log(line));

  const wanted = (issue: Served, cooking: ReadonlySet<number>): boolean => {
    const before = readText(sourceOf(issue.number), null);
    if (!issue.trusted || before === (issue.bodyDigest ?? "")) return false;
    const taken = issue.labels.includes(LABELS.taken);
    return before === null ? taken && cooking.has(issue.number) : taken || issue.labels.includes(LABELS.inPass);
  };

  const ended = (run: Finished): void => {
    const ticket = run.issue as number, scenarios = run.result.trim();
    if (run.end.code !== 0 || run.end.erreur !== null) return log(`#${ticket} its scenarios writer failed (${run.end.erreur ?? `exit code ${run.end.code}`}): the pass judges without scenarios`);
    if (!/^## /m.test(scenarios)) return log(`#${ticket} its scenarios writer wrote no scenario: the pass judges without scenarios`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(scenariosOf(ticket), `${scenarios}\n`);
    log(`#${ticket} scenarios written`);
  };

  const sweep = (open: ReadonlySet<number>): void => {
    for (const name of readdirSync(dir, { withFileTypes: true }).map((entry) => entry.name)) if (!open.has(Number.parseInt(name, 10))) rmSync(join(dir, name), { force: true });
  };

  const begin = async (ticket: number, digest: string): Promise<void> => {
    startRun(runs, { kind: "scenarios", issue: ticket, pr: null, worktree: null }, await launch(ticket));
    mkdirSync(dir, { recursive: true });
    rmSync(scenariosOf(ticket), { force: true });
    writeFileSync(sourceOf(ticket), digest);
  };

  return {
    async turn(issues: readonly Served[], running: readonly Run[]): Promise<number[]> {
      try {
        const writing = listRuns(runs, log);
        for (const run of writing.finished) (ended(run), recordRunTokens(state, run, undefined, engineOfRun(run.engine)), forget(run));
        mkdirSync(dir, { recursive: true });
        sweep(new Set(issues.map((issue) => issue.number)));
        const next = writing.running.length === 0 ? issues.find((issue) => wanted(issue, new Set(running.filter((run) => run.kind === "cook").map((run) => run.issue as number)))) : undefined;
        if (next !== undefined) await begin(next.number, next.bodyDigest ?? "");
        return (next === undefined ? [] : [next.number]).concat(writing.running.filter((run) => now() - run.started < WRITER_TIMEOUT_MS || !tell(`#${run.issue} its scenarios writer timed out after ${WRITER_TIMEOUT_MS / 60_000} min: the pass judges without scenarios`)).map((run) => run.issue as number));
      } catch (error) {
        tell(`scenarios — ${(error as Error).message}`);
        return [];
      }
    },
  };
}
