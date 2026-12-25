// The app's ticket store, in Brigade's words; only `ticket-store/` knows the provider (`github.ts`). A read gesture returns what its reader gives (`T`), so the caller shapes errors.
import type { AnswerGitHub } from "../account/board/client.ts";
import type { MethodOfWriting } from "../priority.ts";
type Raw = Record<string, unknown>;
export type Writer = (method: MethodOfWriting, path: string, body?: unknown) => Promise<AnswerGitHub>;
export type TicketStore<T = unknown> = {
  // A ticket, its timeline of events, its comments (since `since` ms, or one `page` of a hundred), and the tickets that block it.
  ticket(ticket: number): Promise<T>; timeline(ticket: number): Promise<T>; comments(ticket: number, since?: number, page?: number): Promise<T>; blockers(ticket: number): Promise<T>;
  // Every comment of a ticket, oldest first; the open tickets, oldest first (of one `label`); the tickets of one `label`, open or closed; the closed tickets whose body says `Epic: #epic`.
  allComments(ticket: number): Promise<Raw[]>; open(label?: string): Promise<Raw[]>; labelled(label: string): Promise<Raw[]>; closedChildren(epic: number): Promise<Raw[]>;
  // The comments of every ticket posted since `since` (ms), with their `created_at` and `author_association`; none where the provider cannot list them so.
  saidSince(since: number): Promise<Raw[]>;
  // What the agents did lately: the latest comments, label events, tickets, and closing-pass tickets (`last` of them).
  activity(last: number): Promise<[T, T, T, T]>;
  // Comment on a ticket, put a label on it, take one off; the provider's answer.
  comment(ticket: number, body: string): Promise<AnswerGitHub>; label(ticket: number, label: string): Promise<AnswerGitHub>; unlabel(ticket: number, label: string): Promise<AnswerGitHub>;
  // The gestures an agent or the setup makes: the tickets (not deliveries) that match a text (closed ones too with `all`), a new ticket, a ticket closed or reopened, a label created or, when it exists, its description corrected.
  find(query: string, all?: boolean): Promise<Raw[]>; create(title: string, body: string, labels: string[]): Promise<AnswerGitHub>; setState(ticket: number, state: "open" | "closed"): Promise<AnswerGitHub>; ensureLabel(name: string, color: string, description: string): Promise<AnswerGitHub>;
  // The labels that exist, and one renamed (its tickets keep it).
  labels(): Promise<Raw[]>; renameLabel(from: string, to: string): Promise<AnswerGitHub>;
};
