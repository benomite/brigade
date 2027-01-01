import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
type Verdict = { merge: true } | { merge: false; reason: string };

const scenariosFile = (state: string, ticket: number): string => join(state, "scenarios", `${ticket}.md`);

const scenarioCount = (scenarios: string): number => scenarios.split("\n").filter((line) => line.startsWith("## ")).length;

function readScenarios(state: string, ticket: number): string {
  const file = scenariosFile(state, ticket);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

function judgedOnScenarios(verdict: Verdict | null, scenarios: string, answer: string): Verdict | null {
  const count = scenarioCount(scenarios);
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
      const scenarios = readScenarios(state, ticket);
      carried.set(ticket, scenarios);
      return scenarios;
    },
    judge: (run: { issue: number | null; result: string }, verdict: Verdict | null): Verdict | null => judgedOnScenarios(verdict, carried.get(run.issue as number) ?? "", run.result),
  };
};
