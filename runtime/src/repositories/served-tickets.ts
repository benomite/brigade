import { join } from "node:path";
import type { Gestures, Issue, PullRequest } from "../kitchen/index.ts";
import { readState, writeState } from "../shared/index.ts";
import { closeAsDelivered, partialDelivery } from "./delivery-closing.ts";

export function servedTickets({ state, act, log }: { state: string; act: Gestures; log: (line: string) => void }) {
  const file = join(state, "served.json"), servedBy = readState<Record<number, number>>(file, {}, log), mergedThisTurn = new Set<number>();
  const close = (pr: number, said: string) => act.closePr(pr, `Closed by the kitchen: ${said}.`).then(() => log(`PR #${pr} closed and its branch deleted: ${said}`), (error: Error) => log(`PR #${pr} could not be closed — ${error.message}`));
  async function closedAsDuplicate(ticket: number, pr: number) {
    const delivery = servedBy[ticket];
    if (delivery === undefined || delivery === pr) return false;
    await close(pr, `ticket #${ticket} is already served by ${(await act.link(delivery)) || `delivery ${delivery}`}, so this delivery is not merged`);
    return true;
  }
  return {
    tickets: () => new Set(Object.keys(servedBy).map(Number)),
    closedAsDuplicate,
    async merged(ticket: number, delivery: number) {
      if (partialDelivery(await act.prBody(delivery))) return;
      servedBy[ticket] = delivery;
      mergedThisTurn.add(ticket);
      writeState(file, servedBy);
    },
    async sweep(issues: readonly Issue[], prs: readonly PullRequest[], busy: ReadonlySet<number>) {
      const open = new Map(issues.map((issue) => [issue.number, issue]));
      for (const ticket of Object.keys(servedBy).map(Number)) if (!open.has(ticket)) delete servedBy[ticket];
      writeState(file, servedBy);
      for (const pr of prs.filter((one) => !busy.has(one.issue))) {
        if (open.has(pr.issue)) await closedAsDuplicate(pr.issue, pr.number);
        else if ((await act.state(pr.issue)) === "closed") await close(pr.number, `ticket #${pr.issue} is closed, so this pull request has nothing left to merge`);
      }
      for (const [ticket, issue] of open) if (servedBy[ticket] !== undefined && !mergedThisTurn.has(ticket)) await closeAsDelivered(act, issue, servedBy[ticket]);
      mergedThisTurn.clear();
    },
  };
}
