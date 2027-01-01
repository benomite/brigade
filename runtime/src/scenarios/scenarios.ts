import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Verdict } from "../kitchen/index.ts";

function judgedOnScenarios(verdict: Verdict | null, scenarios: string, answer: string): Verdict | null {
  const count = (scenarios.match(/^## /gm) ?? []).length;
  if (count === 0) return verdict;
  const lines = Array.from({ length: count }, (_, at) => answer.split("\n").findLast((line) => new RegExp(`^\\s*SCENARIO ${at + 1}\\s*:`, "i").test(line)));
  const missing = lines.flatMap((line, at) => (line === undefined ? [at + 1] : []));
  if (missing.length > 0) return { merge: false, reason: `the pass's answer leaves out the line of scenario ${missing.join(", ")}: it writes \`SCENARIO <n>: held\` or \`SCENARIO <n>: failed — <what happened>\` for each of the ${count} hidden scenarios` };
  const failed = lines.flatMap((line) => (line !== undefined && /^\s*SCENARIO \d+\s*:\s*failed/i.test(line) ? [line.trim()] : []));
  if (failed.length > 0) return { merge: false, reason: `a hidden scenario of the ticket failed: ${failed.join(" ")}` };
  return verdict;
}

export const scenariosOf = (state: string) => {
  const carried = new Map<number, string>();
  return {
    read: (ticket: number): string => {
      const file = join(state, "scenarios", `${ticket}.md`);
      const scenarios = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
      carried.set(ticket, scenarios);
      return scenarios;
    },
    judge: (run: { issue: number | null; result: string }, verdict: Verdict | null): Verdict | null => judgedOnScenarios(verdict, carried.get(run.issue as number) ?? "", run.result),
  };
};
