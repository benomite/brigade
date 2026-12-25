// A ticket whose pull request was merged (by the chef, by GitHub's own button, by a merge the kitchen did not see end) stays open with `in-pass` or `taken`
// when nothing closed it: no `Closes #N` reached the merge commit, or the merge went into an epic's branch. The kitchen closes it, whatever the merge says.
import { cookedIssueOfBranch } from "./code-host/github/github.ts";
import { epicBranch } from "./epics.ts";
import type { Issue, PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/gestures.ts";
import { LABELS } from "./shared/labels.ts";

export function mergedTicketSweep({ act, base, log }: { act: Pick<Gestures, "mergedPrs" | "prBody" | "link" | "close" | "labels">; base: string; log: (line: string) => void }) {
  return async function sweep(issues: Issue[], prs: PullRequest[], busy: Set<number> = new Set()) {
    const open = new Set(prs.map((pr) => pr.issue));
    const waiting = issues.filter((one) => (one.labels.includes(LABELS.inPass) || one.labels.includes(LABELS.taken)) && !open.has(one.number) && !busy.has(one.number));
    if (waiting.length === 0) return;
    const targets = [...new Set(waiting.map((one) => (one.epic === undefined ? base : epicBranch(one.epic))))];
    const merged = new Map<number, { number: number; at: string }>();
    for (const target of targets) for (const pr of await act.mergedPrs(target)) {
      const ticket = cookedIssueOfBranch(pr.branch);
      if (pr.merged === null || ticket === undefined) continue;
      // The latest merged PR of a ticket decides: an earlier `Part of #N` delivery must not hide the final one.
      const key = Number(ticket) * 2 + (target === base ? 0 : 1), known = merged.get(key);
      if (known === undefined || pr.merged > known.at || (pr.merged === known.at && pr.number > known.number)) merged.set(key, { number: pr.number, at: pr.merged });
    }
    for (const issue of waiting) {
      const delivery = merged.get(issue.number * 2 + (issue.epic === undefined ? 0 : 1))?.number;
      if (delivery === undefined) continue;
      try {
        // A partial delivery (`Part of #N`) closes nothing: its ticket keeps its remaining points.
        if (/^Part of \S+\s*$/m.test(await act.prBody(delivery))) continue;
        const link = await act.link(delivery);
        await act.close(issue.number, `Delivered: merged${link === "" ? ` (delivery ${delivery})` : ` in ${link}`}.`, "completed");
        await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved, LABELS.taken, ...issue.labels.filter((label) => /^try:\d+$/.test(label))]);
        log(`#${issue.number} closed: its PR #${delivery} is merged`);
      } catch (error) {
        log(`#${issue.number} not closed although its PR #${delivery} is merged — ${(error as Error).message}`);
      }
    }
  };
}
