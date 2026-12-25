// The code host: where git lives (a delivery is a pull or merge request); only `code-host/` knows the provider (`github.ts`; `docs/seams.md`).
// What the kitchen's branches and folders ended in before #6342 (the code host's name): a station updated from then still holds some, and recognises them.
export const LEGACY_SUFFIX = "-github";
export type Run = { id: number; name: string; event: string; status: string; conclusion: string | null };
import type { Failure, Result } from "./github/ci.ts";
export type CodeHost = {
  createBranch(name: string, from: string): Promise<void>; // one that exists is left as it is
  openPr(ticket: number, base: string, title: string, report?: string, branch?: string): Promise<string>; // returns what it could not do, "" when the delivery holds the report
  openEpicPr(epic: number, base: string, title: string, body: string): Promise<string>;
  issueLink(issue: number): string; commitLink(sha: string): string; branchLink(name: string): string; imageLink(sha: string, path: string): string; // where a person reads an issue (of this project's tickets), a commit, a branch, the raw file of a path at a commit (an image shown in a card)
  link(delivery: number): Promise<string>; // where a person reads the delivery (its URL; "" when the provider gives none)
  prBody(delivery: number): Promise<string>; setPrBody(delivery: number, body: string): Promise<void>;
  merge(delivery: number, head: string): Promise<string>; isMerged(delivery: number): Promise<boolean>; // merge is refused if the branch is no longer at `head`
  closePr(delivery: number, reason: string): Promise<string>; restartPr(delivery: number): Promise<void>; updatePr(delivery: number): Promise<void>; // closed with its branch deleted; closed and reopened, its checks start again; its branch brought up to date with the base, a new head
  prSize(delivery: number): Promise<{ additions: number; deletions: number }>;
  mergedPrs(base: string): Promise<Array<{ number: number; opened: string; merged: string | null; branch: string }>>;
  headOf(base: string): Promise<string | undefined>; // the last commit of the base branch
  runs(commit: string): Promise<Run[]>; cancelRun(run: number): Promise<void>; rerunFailed(run: number): Promise<void>; failedJobs(commit: string): Promise<Array<{ run: number; job: number }>>;
  // What the kitchen reads for the agents and for the epics' branches, on the host the project declares.
  baseFacts(base: string, mask: (raw: string) => string, local?: { list: () => Promise<string[]>; read: (path: string) => Promise<string> }): Promise<string>; // what the supervisor sees of the base: its last runs, its last merge, what failed
  pullsText(branches: string[] | null): Promise<string>; // the deliveries an agent would have asked for: null the open ones, else those of these branches
  previousReport(issue: number, delivery: number, mask: (raw: string) => string, log: (line: string) => void): Promise<string>; // the report of a ticket's last delivery, fenced as data; "" when none
  result(branch: string, sha: string): Promise<Result>; hasRun(branch: string, sha: string): Promise<boolean>; whatFailed(failures: Failure[], mask: (raw: string) => string): Promise<string>; // the verdict of a commit of a branch, whether any run started for it, what failed
  failedLogs(delivery: number | string): Promise<Array<{ name: string; steps?: string; log: string }>>; // every failed job, its steps and its whole log; a branch name stands for its head, whose result must be complete
};
// What the files outside this folder take of the adapters, by one door (the provider's name stays here).
export { branchOf, issueOfBranch } from "./github/github.ts";
export { bringBaseIn } from "./github/branch.ts";
export type { Failure, Result } from "./github/ci.ts";
