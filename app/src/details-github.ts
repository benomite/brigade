// What a ticket's sheet reads when it opens (#5279, spec 7.2 and 9): the issue, its comments, its timeline and its PR, given as
// plain text. Kept per ticket until the board's key for it changes; never polled; nothing starts during a quota pause.
import type { CallGitHub } from "./board/client.ts";

export type Event = { event: "filed" | "taken" | "delivered" | "sent back" | "parked" | "answered" | "merged" | "released"; at: string; try?: number };
export type Details = { sans: string } | { history: Event[]; asks: string; done?: string; refusal?: string; waitsFor?: number[]; epic?: number };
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

async function readDetails(call: CallGitHub, repository: string, ticket: number, pr: number | null, card: CardKey): Promise<Details> {
  const base = `/repos/${repository}`;
  const [issue, comments, timeline, pull] = await Promise.all([
    read(call, `${base}/issues/${ticket}`),
    read(call, `${base}/issues/${ticket}/comments?per_page=100`),
    read(call, `${base}/issues/${ticket}/timeline?per_page=100`),
    pr === null ? null : read(call, `${base}/pulls/${pr}`),
  ]);
  const found: Event[] = [];
  const add = (event: Event["event"], when: unknown, more: { try?: number } = {}) => {
    const at = dated(when);
    if (at !== null) found.push({ event, at, ...more });
  };
  const opened = object(issue);
  add("filed", opened.created_at);
  for (const item of list(timeline)) {
    const name = text(object(item.label).name);
    if (item.event === "labeled" && name === "taken") add("taken", item.created_at);
    else if (item.event === "labeled" && /^try:\d+$/.test(name)) add("sent back", item.created_at, { try: Number(name.slice(4)) });
    else if (item.event === "labeled" && /^parked(:|$)/.test(name)) add("parked", item.created_at);
    else if (item.event === "unlabeled" && name === "parked:chef") add("answered", item.created_at);
  }
  const merged = object(pull);
  add("delivered", merged.created_at);
  add("merged", merged.merged_at);
  if (dated(merged.merged_at) !== null && text(object(merged.base).ref).startsWith("epic/")) add("released", opened.closed_at);
  found.sort((a, b) => a.at.localeCompare(b.at));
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
