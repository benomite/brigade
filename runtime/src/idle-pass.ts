// A ticket in pass whose pull request has green CI and no conflict is judged by a pass within minutes. When no pass has run for it
// for `IDLE_MS` (whatever kept it from starting), the ticket drops `in-pass` and goes back to the queue, never staying in pass with no pass.
// The time runs from when the kitchen first saw it so, kept on disk across restarts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS, has, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export const IDLE_MS = 30 * 60_000;

type Memory = Record<string, { head: string; since: number }>;
type Deps = { file: string; act: Pick<Gestures, "labels" | "comment">; now: () => number; log: (line: string) => void };

export function idlePassWatch({ file, act, now, log }: Deps) {
  return async function requeueIdle({ issues, prs }: { issues: Issue[]; prs: PullRequest[] }, passing: readonly number[]) {
    const before: Memory = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, memory: Memory = {}, at = now();
    for (const issue of issues.filter((one) => has(one, LABELS.inPass) && !passing.includes(one.number))) {
      const pr = prs.find((one) => one.issue === issue.number);
      if (pr === undefined || pr.conflicting || pr.checks !== "success" || issues.some((one) => one.epic === issue.number)) continue;
      const head = pr.head ?? "", entry = memory[issue.number] = before[issue.number]?.head === head ? before[issue.number] as Memory[string] : { head, since: at };
      if (at - entry.since < IDLE_MS) continue;
      const minutes = Math.round((at - entry.since) / 60_000);
      await act.comment(issue.number, `Back on the rail: PR #${pr.number} (commit ${head.slice(0, 7)}) has had a green CI and no conflict for ${minutes} minutes in pass with no pass running for it.`);
      await act.labels(issue.number, [], [LABELS.inPass]);
      log(`#${issue.number} back on the rail — in pass for ${minutes} minutes with no pass running, PR #${pr.number} green`);
      delete memory[issue.number];
    }
    writeFileSync(file, JSON.stringify(memory));
  };
}
