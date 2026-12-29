import { cookedIssueOfBranch } from "../code-host/index.ts";
import { epicBranch } from "../epics/index.ts";
import type { Issue, PullRequest, Gestures } from "../kitchen/index.ts";
import { LABELS } from "../shared/index.ts";
import { closeAsDelivered, partialDelivery } from "./delivery-closing.ts";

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
      const key = Number(ticket) * 2 + (target === base ? 0 : 1), known = merged.get(key);
      if (known === undefined || pr.merged > known.at || (pr.merged === known.at && pr.number > known.number)) merged.set(key, { number: pr.number, at: pr.merged });
    }
    for (const issue of waiting) {
      const delivery = merged.get(issue.number * 2 + (issue.epic === undefined ? 0 : 1))?.number;
      if (delivery === undefined) continue;
      try {
        if (partialDelivery(await act.prBody(delivery))) continue;
        await closeAsDelivered(act, issue, delivery);
        log(`#${issue.number} closed: its PR #${delivery} is merged`);
      } catch (error) {
        log(`#${issue.number} not closed although its PR #${delivery} is merged — ${(error as Error).message}`);
      }
    }
  };
}
