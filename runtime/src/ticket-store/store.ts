// The ticket store: where the tickets, their labels, comments and the chef's answers live; only `ticket-store/` knows the provider (`github.ts`; `docs/seams.md`).
import type { Issue, PullRequest } from "../kitchen/decide.ts";

export type Ticket = { number: number; title: string; body: string; open: boolean; created: string; labels: string[]; trusted: boolean };
export type TicketStore = {
  // The open tickets of the turn, the epic branches, the kitchen's own account; the deliveries come back when the provider answers them in the same read.
  queue(): Promise<{ issues: Issue[]; prs: PullRequest[]; epicBranches: number[]; viewer?: string }>;
  text(ticket: number): Promise<string>; // what an agent may read: title, body and comments of trusted authors only
  comments(ticket: number): Promise<Array<{ author: string; body: string }>>; // the trusted ones, oldest first
  state(ticket: number): Promise<"open" | "closed" | undefined>; body(ticket: number): Promise<string>;
  latest(page?: number): Promise<Ticket[]>; // newest first, closed ones included
  labels(ticket: number, add: string[], remove?: string[]): Promise<void>; // the rail and the park, in one gesture
  ensureLabels(names: string[]): Promise<void>;
  close(ticket: number, body: string, reason?: string): Promise<void>; // closed, read back closed, then commented
  comment(ticket: number, body: string, marker?: string): Promise<string>; // `marker`: the one the kitchen puts after its text
  appendToBody(ticket: number, lines: string): Promise<void>; open(title: string, body: string, labels?: string[]): Promise<number>;
  openMarked(title: string, body: string, labels: string[]): Promise<number>; // its text left as written (the closer's own mark)
  labelled(label: string, limit: number, all?: boolean): Promise<Array<{ number: number; title: string; open: boolean; fixes?: number[]; closed?: string }>>; // the tickets that carry a label, open ones only unless `all`; `fixes`, the pull requests that close each; `closed`, when it was
  blockers(ticket: number): Promise<number[]>; block(ticket: number, blocker: number): Promise<void>;
  writeNote(ticket: number, body: string, note?: number): Promise<number>; // the cook's plan: posted, then edited by id; a deleted one throws with `gone`
  childrenOf(epic: number): Promise<Array<{ number: number; title: string; body: string; dropped: boolean }>>;
};
