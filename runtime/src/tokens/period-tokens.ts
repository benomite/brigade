import { join } from "node:path";
import { cookedIssueOfBranch, type CodeHost } from "../code-host/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
import { readTokenRecords, tokenLedgerFile, tokensByRole, totalOf, type TokenRecord } from "./token-ledger.ts";

type Host = Pick<CodeHost, "mergedPrs"> & Pick<TicketStore, "comments">;
type Work = { merged: number[]; sentBack: number[]; reworked: Array<{ ticket: number; at: number }> };
const SENT_BACK = /^Sent back to a cook/;
const MONDAY_FIRST = 6;
const DAYS_IN_WEEK = 7;

const dayStart = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
const weekStart = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + MONDAY_FIRST) % DAYS_IN_WEEK)).getTime();

function reworkedRuns(records: readonly TokenRecord[]): Work["reworked"] {
  const taken = new Set<number>();
  return [...records].sort((a, b) => a.at - b.at).flatMap((record) => {
    if (record.role !== "cook" || record.issue === null) return [];
    const again = taken.has(record.issue);
    taken.add(record.issue);
    return again ? [{ ticket: record.issue, at: record.at }] : [];
  });
}

async function workOf(host: Host, base: string, records: readonly TokenRecord[], since: number): Promise<Work> {
  const merged = (await host.mergedPrs(base)).flatMap((pr) => {
    const ticket = cookedIssueOfBranch(pr.branch), at = Date.parse(pr.merged ?? "");
    return ticket === undefined || at < since ? [] : [{ ticket: Number(ticket), at }];
  });
  const tickets = new Set([...merged.map((one) => one.ticket), ...records.filter((record) => record.at >= since && record.issue !== null).map((record) => record.issue as number)]);
  const sentBack: number[] = [];
  for (const ticket of tickets) for (const comment of await host.comments(ticket)) if (SENT_BACK.test(comment.body) && comment.at >= since) sentBack.push(comment.at);
  return { merged: merged.map((one) => one.at), sentBack, reworked: reworkedRuns(records) };
}

function periodOf(records: readonly TokenRecord[], work: Work, since: number) {
  const roles = tokensByRole(records.filter((record) => record.at >= since));
  return {
    since: new Date(since).toISOString(),
    roles,
    total: totalOf(roles),
    work: {
      merged: work.merged.filter((at) => at >= since).length,
      sentBack: work.sentBack.filter((at) => at >= since).length,
      reworked: new Set(work.reworked.filter((run) => run.at >= since).map((run) => run.ticket)).size,
    },
  };
}

export async function periodTokens(station: string, project: string, base: string, host: Host, now: Date): Promise<string> {
  const records = readTokenRecords(tokenLedgerFile(join(station, "kitchen", project)));
  const week = weekStart(now), work = await workOf(host, base, records, week);
  return JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, day: periodOf(records, work, dayStart(now)), week: periodOf(records, work, week) });
}
