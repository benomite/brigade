import type { Issue, PullRequest } from "../kitchen/index.ts";

export type Ticket = { number: number; title: string; body: string; open: boolean; created: string; labels: string[]; trusted: boolean };
export type TicketStore = {
  queue(): Promise<{ issues: Issue[]; prs: PullRequest[]; epicBranches: number[]; viewer?: string }>;
  text(ticket: number): Promise<string>;
  comments(ticket: number): Promise<Array<{ author: string; body: string; at: number }>>;
  state(ticket: number): Promise<"open" | "closed" | undefined>; body(ticket: number): Promise<string>;
  latest(page?: number): Promise<Ticket[]>;
  labels(ticket: number, add: string[], remove?: string[]): Promise<void>;
  ensureLabels(names: string[]): Promise<void>;
  close(ticket: number, body: string, reason?: string): Promise<void>;
  comment(ticket: number, body: string, marker?: string): Promise<string>;
  appendToBody(ticket: number, lines: string): Promise<void>; open(title: string, body: string, labels?: string[]): Promise<number>;
  openMarked(title: string, body: string, labels: string[]): Promise<number>;
  labelled(label: string, limit: number, all?: boolean): Promise<Array<{ number: number; title: string; open: boolean; fixes?: number[] }>>;
  blockers(ticket: number): Promise<number[]>; block(ticket: number, blocker: number): Promise<void>;
  writeNote(ticket: number, body: string, note?: number): Promise<number>;
  childrenOf(epic: number): Promise<Array<{ number: number; title: string; body: string; dropped: boolean }>>;
};
