// The app's code host (deliveries = pull requests, checks), in Brigade's words; only `code-host/` knows the provider (`github.ts`). A read returns what its reader gives (`T`).
import type { AnswerGitHub } from "../account/board/client.ts";
type Raw = Record<string, unknown>;
export type CodeHost<T = unknown> = {
  // A delivery; the open ones; the closed ones, latest updated first, down to those updated before `since` (ms); the ones closed onto an epic's branch.
  pull(delivery: number): Promise<T>; openPulls(): Promise<Raw[]>; closedPulls(since: number): Promise<Raw[]>; closedOnEpic(epic: number): Promise<Raw[]>;
  // The checks and statuses of a commit (a ref), and the commit a branch points at.
  checks(ref: string): Promise<[T, T]>; branchHead(branch: string): Promise<T>;
  // One page (a hundred) of the files a delivery changes, each with its `filename`.
  pullFiles(delivery: number, page: number): Promise<T>;
  // A file of the repository, or a folder listing, at a ref (the default branch when none).
  file(path: string, ref?: string | null): Promise<T>;
  // A branch from a commit, a file written (`PUT`) or deleted (`DELETE`) on it, a delivery opened from it, the branch deleted.
  createBranch(name: string, commit: string): Promise<AnswerGitHub>; writeFile(method: "PUT" | "DELETE", path: string, body: unknown): Promise<AnswerGitHub>; openPull(body: unknown): Promise<AnswerGitHub>; deleteBranch(name: string): Promise<AnswerGitHub>;
  // The deliveries that match a text (closed ones too with `all`), a delivery closed or reopened, and the repository itself (its name, base branch, what the account may do on it).
  findPulls(query: string, all?: boolean): Promise<Raw[]>; setPullState(delivery: number, state: "open" | "closed"): Promise<AnswerGitHub>; repository(): Promise<T>;
};
