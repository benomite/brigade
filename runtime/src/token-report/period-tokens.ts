import { cookedIssueOfBranch, type CodeHost } from "../code-host/index.ts";
import { epicBranch } from "../epics/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeState } from "../shared/index.ts";
import { sentBackLedger, tokenSplits } from "../tokens/index.ts";

type TokenRecord = ReturnType<typeof tokenSplits.records>[number];

type Host = Pick<CodeHost, "mergedPrs"> & Pick<TicketStore, "queue">;
type Dated = { ticket: number; at: number };
type Work = { merged: Dated[]; sentBack: number[]; reworked: Dated[] };
const MERGED_CACHE_MS = 10 * 60_000;
const daysSinceMonday = (now: Date) => (now.getDay() + 6) % 7;

const midnight = (now: Date, daysBack: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack).getTime();

function reworkedRuns(records: readonly TokenRecord[]): Dated[] {
  const taken = new Set<number>();
  return [...records].sort((a, b) => a.at - b.at).flatMap((record) => {
    if (record.role !== "cook" || record.issue === null) return [];
    const again = taken.has(record.issue);
    taken.add(record.issue);
    return again ? [{ ticket: record.issue, at: record.at }] : [];
  });
}

type MergedCache = { readAt: number; prs: Awaited<ReturnType<Host["mergedPrs"]>> };

async function mergedPrsOf(dir: string, host: Host, base: string, now: number) {
  const file = join(dir, "merged-prs.json"), cached = readJson<MergedCache>(file, { readAt: 0, prs: [] });
  if (now - cached.readAt < MERGED_CACHE_MS) return cached.prs;
  const targets = [base, ...(await host.queue()).epicBranches.map(epicBranch)];
  const prs = (await Promise.all(targets.map((target) => host.mergedPrs(target)))).flat();
  mkdirSync(dir, { recursive: true }), writeState(file, { readAt: now, prs });
  return prs;
}

function periodOf(records: readonly TokenRecord[], work: Work, since: number) {
  return {
    since: new Date(since).toISOString(),
    ...tokenSplits.of(records.filter((record) => record.at >= since)),
    noTicket: tokenSplits.of(records.filter((record) => record.at >= since && record.issue === null)).roles,
    work: {
      merged: new Set(work.merged.filter((one) => one.at >= since).map((one) => one.ticket)).size,
      sentBack: work.sentBack.filter((at) => at >= since).length,
      reworked: new Set(work.reworked.filter((run) => run.at >= since).map((run) => run.ticket)).size,
    },
  };
}

export async function periodTokens(station: string, project: string, base: string, host: Host, now: Date): Promise<string> {
  const records = tokenSplits.records(station, project);
  const prs = await mergedPrsOf(join(station, "kitchen", project), host, base, now.getTime());
  const merged = prs.flatMap((pr) => {
    const ticket = cookedIssueOfBranch(pr.branch);
    return ticket === undefined ? [] : [{ ticket: Number(ticket), at: Date.parse(pr.merged ?? "") }];
  });
  const work = { merged, sentBack: sentBackLedger.of(station, project).map(({ at }) => at), reworked: reworkedRuns(records) };
  const week = midnight(now, daysSinceMonday(now));
  return JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, day: periodOf(records, work, midnight(now, 0)), week: periodOf(records, work, week) });
}
