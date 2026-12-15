// The code host: where git lives (a delivery is a pull or merge request); only `code-host/` knows the provider (`github.ts`; `docs/seams.md`).
export type Run = { id: number; name: string; event: string; status: string; conclusion: string | null };
export type CodeHost = {
  createBranch(name: string, from: string): Promise<void>; // one that exists is left as it is
  openPr(ticket: number, base: string, title: string, report?: string): Promise<string>; // returns what it could not do, "" when the delivery holds the report
  openEpicPr(epic: number, base: string, title: string, body: string): Promise<string>;
  link(delivery: number): Promise<string>; // where a person reads the delivery (its URL; "" when the provider gives none)
  prBody(delivery: number): Promise<string>; setPrBody(delivery: number, body: string): Promise<void>;
  merge(delivery: number, head: string): Promise<string>; isMerged(delivery: number): Promise<boolean>; // merge is refused if the branch is no longer at `head`
  closePr(delivery: number, reason: string): Promise<string>; restartPr(delivery: number): Promise<void>; updatePr(delivery: number): Promise<void>; // closed with its branch deleted; closed and reopened, its checks start again; its branch brought up to date with the base, a new head
  prSize(delivery: number): Promise<{ additions: number; deletions: number }>;
  mergedPrs(base: string): Promise<Array<{ number: number; opened: string; merged: string | null; branch: string }>>;
  headOf(base: string): Promise<string | undefined>; // the last commit of the base branch
  runs(commit: string): Promise<Run[]>; cancelRun(run: number): Promise<void>; rerunFailed(run: number): Promise<void>; failedJobs(commit: string): Promise<Array<{ run: number; job: number }>>;
  failedLogs(delivery: number | string, max?: number, lines?: number): Promise<Array<{ name: string; log: string }>>; // a branch name stands for its head, whose result must be complete
};
