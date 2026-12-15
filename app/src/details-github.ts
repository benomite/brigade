// What a ticket's sheet reads when it opens (spec 7.2 and 9): the issue, its comments, its timeline and its PR, given as
// plain text. Kept per ticket until the board's key for it changes; never polled; nothing starts during a quota pause.
import type { CallGitHub } from "./account/board/client.ts";
import { githubTickets } from "./ticket-store/github.ts";
import { githubHost } from "./code-host/github.ts";
import { tokensOf } from "./board/kitchen-board.ts";
import { LABELS } from "../../runtime/src/shared/labels.ts";

// One step of a ticket's life; `tokens`: what its runs spent from this step to the next, when the kitchen wrote it.
export type Event = { event: "filed" | "qualified" | "taken" | "delivered" | "sent back" | "approved" | "parked" | "answered" | "merged" | "released"; at: string; try?: number; tokens?: number };
export type Details = { sans: string } | { history: Event[]; asks: string; done?: string; refusal?: string; waitsFor?: number[]; epic?: number; engine?: string };
export type CardKey = { key: string; waitsFor?: number[]; epic?: number };
type Raw = Record<string, unknown>;
const object = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(object) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const dated = (value: unknown): string | null => (Number.isNaN(Date.parse(text(value))) ? null : new Date(text(value)).toISOString());

// GitHub's text as text: comments, images (their alt text stays) and tags are dropped, never rendered.
export const plain = (raw: string): string =>
  raw.replace(/<!--[\s\S]*?-->/g, "").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>\n]*>/g, "").replace(/\n{3,}/g, "\n\n").trim();

const START = 400;
// The acceptance criteria section of the body; without one, the start of the body.
function asks(body: string): string {
  const section = /^#{1,6}\s*acceptance criteria\s*$([\s\S]*?)(?=^#{1,6}\s|(?![\s\S]))/im.exec(plain(body))?.[1]?.trim();
  return section ? section : plain(body).slice(0, START);
}

const CLOSING = /^\s*(?:closes|fixes|resolves)\s+#\d+\s*$/i;
const done = (body: string) => plain(body.split("\n").filter((line) => !CLOSING.test(line)).join("\n"));

async function read(call: CallGitHub, path: string): Promise<unknown> {
  const answer = await call(path);
  if (answer.status !== 200) throw new Error(`GitHub answered HTTP ${answer.status} to ${path}`);
  return answer.data;
}

// Each `spent:<n>` label is the ticket's running total, written just after a run's outcome (run-cost.ts): what it added
// is paid to the step that run worked in, the one before the last step it follows. Rounded, as the label is.
function costSteps(steps: Event[], spent: readonly { at: string; total: number }[]): void {
  let before = 0;
  for (const { at, total } of spent.toSorted((a, b) => a.at.localeCompare(b.at))) {
    const after = steps.filter((step) => step.at <= at).length;
    const step = steps[Math.max(0, after - 2)];
    if (step !== undefined && total > before) step.tokens = (step.tokens ?? 0) + total - before;
    before = Math.max(before, total);
  }
}

async function readDetails(call: CallGitHub, repository: string, ticket: number, pr: number | null, card: CardKey): Promise<Details> {
  const get = (path: string) => read(call, path);
  const tickets = githubTickets(repository, get);
  const [issue, comments, timeline, pull] = await Promise.all([tickets.ticket(ticket), tickets.comments(ticket), tickets.timeline(ticket), pr === null ? null : githubHost(repository, get).pull(pr)]);
  const found: Event[] = [];
  const add = (event: Event["event"], when: unknown, more: { try?: number } = {}) => {
    const at = dated(when);
    if (at !== null) found.push({ event, at, ...more });
  };
  const opened = object(issue);
  add("filed", opened.created_at);
  const spent: { at: string; total: number }[] = [];
  let engine: string | undefined; // the last `engine:<id>` label the kitchen wrote: the engine that cooked it, absent from a ticket of before
  for (const item of list(timeline)) {
    const name = text(object(item.label).name);
    const [at, tokens] = [dated(item.created_at), tokensOf([name])];
    if (item.event === "labeled" && /^engine:.+/.test(name)) engine = name.slice(7);
    else if (item.event === "labeled" && name === LABELS.ready && !found.some(({ event }) => event === "qualified")) add("qualified", item.created_at);
    else if (item.event === "labeled" && name === LABELS.taken) add("taken", item.created_at);
    else if (item.event === "labeled" && name === LABELS.inPass) add("delivered", item.created_at);
    else if (item.event === "labeled" && /^try:\d+$/.test(name)) add("sent back", item.created_at, { try: Number(name.slice(4)) });
    else if (item.event === "labeled" && name === LABELS.approved) add("approved", item.created_at);
    else if (item.event === "labeled" && /^parked(:|$)/.test(name)) add("parked", item.created_at);
    else if (item.event === "unlabeled" && name === LABELS.parkedChef) add("answered", item.created_at);
    else if (item.event === "labeled" && at !== null && tokens !== undefined) spent.push({ at, total: tokens });
  }
  const merged = object(pull);
  if (!found.some(({ event }) => event === "delivered")) add("delivered", merged.created_at);
  add("merged", merged.merged_at);
  if (dated(merged.merged_at) !== null && text(object(merged.base).ref).startsWith("epic/")) add("released", opened.closed_at);
  found.sort((a, b) => a.at.localeCompare(b.at));
  costSteps(found, spent);
  // A cook's try after a refusal says which: `try 2`; the first says nothing, as on the card.
  for (const [rank, step] of found.entries()) {
    const back = found.slice(0, rank).findLast(({ event }) => event === "sent back")?.try;
    if (step.event === "taken" && back !== undefined) step.try = back + 1;
  }
  // The refusal applies while the ticket is not merged: the comment written with the latest `try:N` label.
  const back = found.filter((one) => one.event === "sent back").at(-1);
  const refusal = back === undefined || dated(merged.merged_at) !== null ? undefined : list(comments).filter((one) => (dated(one.created_at) ?? "9") <= new Date(Date.parse(back.at) + 60_000).toISOString()).at(-1);
  return {
    history: found,
    asks: asks(text(opened.body)),
    ...(pull === null || text(merged.body) === "" ? {} : { done: done(text(merged.body)) }),
    ...(refusal === undefined ? {} : { refusal: plain(text(refusal.body)) }),
    ...(card.waitsFor === undefined ? {} : { waitsFor: card.waitsFor }),
    ...(card.epic === undefined ? {} : { epic: card.epic }),
    ...(engine === undefined ? {} : { engine }),
  };
}

// One memory per app: a ticket is read again only when the board's key for it changed; a failed reading is not kept.
export function holdTheDetailsGitHub({ appeler: call, enPause: paused }: { appeler: CallGitHub; enPause: () => string | null }) {
  const kept = new Map<string, { key: string; value: Details }>();
  return {
    async lire(repository: string, ticket: number, pr: number | null, card: CardKey): Promise<Details> {
      const slot = `${repository}#${ticket}`;
      const had = kept.get(slot);
      if (had?.key === card.key) return had.value;
      const pause = paused();
      if (pause !== null) return { sans: `not read: ${pause}` };
      try {
        const value = await readDetails(call, repository, ticket, pr, card);
        kept.set(slot, { key: card.key, value });
        return value;
      } catch (error) {
        return { sans: `not read: ${error instanceof Error ? error.message : String(error)}` };
      }
    },
  };
}
