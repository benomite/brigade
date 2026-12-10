// The kanban of a project (runtime/src/kitchen/): the kitchen keeps its whole state in GitHub labels
// (docs/superpowers/specs/2026-11-26-agents-in-prompts.md), so the board is read from them alone — the open issues, the
// open pull requests and those merged in the last 24 hours. Nothing of the old runtime is read: no claim comment, no
// station gist, no `facts`, no merge order, no ticket sheet.
import type { CallGitHub } from "./client.ts";
import { ticketOfThePR } from "./rail-github.ts";
import { LABELS } from "../../../runtime/src/shared/labels.ts";
import { withFacts } from "./card-facts.ts";
import { waitsFor } from "../../../runtime/src/shared/dependencies.ts";
import { PLAN_HEAD, planIn, type PlanStep } from "../../../runtime/src/shared/cook-plan.ts";
import { isTrusted } from "./parked-chef-github.ts";
import { waitingOf, type Waiting } from "./card-waiting.ts";
import { trustedIssue } from "../../../runtime/src/shared/trust.ts";

const { ready: FIRE, taken: TAKEN, inPass: IN_PASS, parked: PARKED, parkedChef: LABEL_PARKED_CHEF } = LABELS;
// The old process's waiting labels, which the kitchen still reads as parked (decide.ts, `LEGACY_PARKED`).
const LEGACY_PARKED = ["waiting", "chef-todo", "blocked-on-human"];
export type BoardColumnKey = "backlog" | "ready" | "cooking" | "pass" | "parked" | "served";
export type BoardCard = { ticket: number; title: string; url: string; tries: number; tokens?: number; pr: { number: number; url: string } | null; forTheChef?: true; waitsFor?: number[]; durationMs?: number; lines?: { added: number; removed: number }; epic?: number; notReleased?: true; mergedAt?: number; size?: "large" | "medium" | "small"; action?: CardAction; urgent?: true; fact?: { text: string; yellow?: true }; facts?: CardTag[]; summary?: string; kind?: CardKind; plan?: PlanStep[]; priority?: number; waiting?: Waiting; untrusted?: true };
// `waiting`: a card parked for someone other than the chef — who, for what, until when (card-waiting.ts); `priority`, its
// `prio:N`, which then says only where it goes when it comes back.
// What a Backlog card is, from its labels: an idea kept for later (`idea`), a bug (`bug`, `fix`), a product need (`product`,
// `feature`), an information ticket (`information`, `info`). Any other Backlog card is plain work waiting to start: no kind.
export type CardKind = "idea" | "bug" | "need" | "information";
export const kindOf = (labels: readonly string[]): CardKind | undefined =>
  labels.includes(LABELS.idea) ? "idea" : labels.some((l) => l === "bug" || l === "fix") ? "bug" : labels.some((l) => l === "product" || l === "feature") ? "need" : labels.some((l) => l === "information" || l === "info") ? "information" : undefined;
// One small tag of a card: every fact the card has, in a row under its summary; a yellow one carries a triangle.
export type CardTag = { text: string; yellow?: true };
export type CardAction = "Answer" | "Choose a direction" | "Approve screens" | "Review and merge" | "See what to do";
export type BoardColumn = { key: BoardColumnKey; title: string; cards: BoardCard[] };
// An open epic (label `epic`) and how far its children are: `children` is every child, open or closed; `done` those closed
// and those whose pull request was merged on `epic/<n>`; `pr`, its open pull request `epic/<n>` → `main`.
export type BoardEpic = { number: number; title: string; url: string; children: number; done: number; backlog: number; ready: number; cooking: number; pass: number; parked: number; left: EpicLeft[]; pr: { number: number; url: string } | null; forTheChef: boolean; isParked: boolean };
// Why an open child that is neither ready, cooking nor in the pass is not moving: it carries `human`, it waits for the
// open ticket `on` (`Depends on #N`), it is parked, or nothing holds it back but the kitchen's turn.
export type EpicLeft = { ticket: number; why: "human" | "depends" | "parked" | "idle"; on?: number };
// `epics` is absent when no epic is open: the board is then what it was before epics.
export type KitchenBoard = { columns: BoardColumn[]; epics?: BoardEpic[] };
// An open issue of the board, as the TODO of the chef reads it (wait-of-chef.ts, `parqueesPourLeChef`): `assignes`, the
// logins of its assignees, who it waits for instead of the chef (vue/cards-assigned/).
export type OpenIssue = { ticket: number; titre: string; url: string; creee: string | null; labels: string[]; assignes?: string[] };

const COLUMNS: readonly { key: BoardColumnKey; title: string }[] = [
  { key: "backlog", title: "Backlog" },
  { key: "ready", title: "Ready" },
  { key: "cooking", title: "Cooking" },
  { key: "pass", title: "Pass" },
  { key: "parked", title: "Parked" },
  { key: "served", title: "Served" },
];

// The line a card shows under its title: what the ticket asks, its first line of prose, without markdown and cut at
// 160 characters. Headings, lists of metadata (`Epic: #N`, `Depends on #N`, `Captures of epic #N`), code fences, quotes and
// comments are not prose.
export function summaryOf(body: unknown): string | undefined {
  let fenced = false;
  for (const raw of text(body).split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    if (fenced || line === "" || /^(#|>|<!--|\||-{3,}$|={3,}$)/.test(line) || /^(Epic|Depends on|Captures of epic|Blocked by)\b/i.test(line)) continue;
    const plain = line.replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]+/g, "").replace(/\s+/g, " ").trim();
    if (plain !== "") return plain.length > 160 ? `${plain.slice(0, 159).trimEnd()}…` : plain;
  }
  return undefined;
}
const agoOf = (ms: number): string => (ms < 3_600_000 ? `${Math.max(1, Math.floor(ms / 60_000))} min` : ms < 48 * 3_600_000 ? `${Math.floor(ms / 3_600_000)} h` : `${Math.floor(ms / 86_400_000)} d`);

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.flatMap((one: unknown) => { const o = object(one); return o === null ? [] : [o]; }) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
// The epic an issue belongs to: `Epic: #N` in its body.
export const epicOf = (body: unknown): number | null => {
  const n = /^\s*Epic:\s*#(\d+)\b/im.exec(text(body))?.[1];
  return n === undefined ? null : Number(n);
};
const labelsOf = (issue: Raw): string[] => list(issue.labels).flatMap(({ name }) => (typeof name === "string" ? [name] : []));

// The refusals so far: the highest `try:N` label (decide.ts, `triesOf`).
export const triesOf = (labels: readonly string[]): number => Math.max(0, ...labels.filter((label) => /^try:\d+$/.test(label)).map((label) => Number(label.slice(4))));
// The tokens a ticket has spent so far: its `spent:<n>` label (`340k`, `1.2m`), written by the kitchen when a run ends.
export const tokensOf = (labels: readonly string[]): number | undefined => {
  const found = labels.flatMap((label) => { const m = /^spent:(\d+(?:\.\d)?)([km])$/.exec(label); return m === null ? [] : [Math.round(Number(m[1]) * (m[2] === "m" ? 1_000_000 : 1000))]; });
  return found.length === 0 ? undefined : Math.max(...found);
};
const parked = (labels: readonly string[]) => labels.some((label) => label === PARKED || label.startsWith(`${PARKED}:`) || LEGACY_PARKED.includes(label));

// The column of an open issue, from its labels alone. A parked ticket is parked whatever else it carries; then the furthest
// step wins — the kitchen keeps `fire` on a ticket it takes, and swaps `taken` for `in-pass` when the cook delivers.
export function columnOf(labels: readonly string[]): Exclude<BoardColumnKey, "served"> {
  if (parked(labels)) return "parked";
  if (labels.includes(IN_PASS)) return "pass";
  if (labels.includes(TAKEN)) return "cooking";
  if (labels.includes(FIRE)) return "ready";
  return "backlog";
}

const ticketOfPr = (pr: Raw): number | null => ticketOfThePR(text(object(pr.head)?.ref), text(pr.body));

const priority = (labels: readonly string[]): number => {
  const found = labels.flatMap((label) => { const n = /^prio:(\d+)$/.exec(label)?.[1]; return n === undefined ? [] : [Number(n)]; });
  return found.length === 0 ? 9 : Math.min(...found);
};

// Why an open child waits, from what the board already read: its labels and the open tickets its body depends on.
function leftOf(ticket: number, labels: readonly string[], body: unknown, column: "backlog" | "parked", open: ReadonlySet<number>, blockedBy: readonly number[]): EpicLeft {
  if (labels.includes(LABELS.human)) return { ticket, why: "human" };
  const on = waitsFor(text(body), blockedBy, open).find((n) => n !== ticket);
  if (on !== undefined) return { ticket, why: "depends", on };
  return { ticket, why: column === "parked" ? "parked" : "idle" };
}

const DAY_MS = 24 * 3_600_000;

// A Cooking card's plan: the last trusted comment that holds the kitchen's copy of it, among those since `since` (the cook's
// take); null without one, or when the comments cannot be read.
async function planOf(read: (path: string) => Promise<unknown>, repository: string, ticket: number, since: number): Promise<PlanStep[] | null> {
  const comments = list(await read(`/repos/${repository}/issues/${ticket}/comments?since=${new Date(since).toISOString()}&per_page=100`).catch(() => null));
  const kept = comments.reverse().find((one) => isTrusted(one) && text(one.body).startsWith(PLAN_HEAD));
  return kept === undefined ? null : planIn(text(kept.body), PLAN_HEAD);
}

// A parked card's wait: the kitchen's word that parked it, among the comments since a little before `parked` was put (the
// kitchen may comment just before it labels); null when the comments cannot be read.
async function waitOf(read: (path: string) => Promise<unknown>, repository: string, ticket: number, since: number): Promise<Waiting | null> {
  const comments = await read(`/repos/${repository}/issues/${ticket}/comments?since=${new Date(since - 10 * 60_000).toISOString()}&per_page=100`).catch(() => null);
  return Array.isArray(comments) ? waitingOf(list(comments)) : null;
}

const labelsOfColumn = (column: BoardColumnKey, labels: readonly string[]): string[] =>
  column === "cooking" ? [TAKEN] : column === "pass" ? [IN_PASS] : column === "ready" ? [FIRE] : column === "parked" ? labels.filter((label) => parked([label])) : [];

// What a card shows beyond its labels, from the issue's timeline and its pull request — the only reads a card costs, with a
// Cooking card's comments since its cook took it, for its cook's plan: the kitchen edits one comment, so the read is a
// free 304 until the plan moves. Nothing
// else of a card is looked for: the kitchen writes no station on GitHub (its comments, its commits and its labels name none,
// and it assigns nobody), so a card shows none.
// What the two reads give is kept (`kept`, one map per repository) under what decides it, and read again only when that
// changes: the times its column's labels were put, while the issue's labels are the same — a busy cook's comments
// change the timeline's ETag at every read, and each read then paid a counted request per card —; the lines of its pull
// request, while its head commit is the same.
// One entry per slot (a ticket, or a pull request), replaced when its key changes: a card back to the same labels reads again (the priority is no step of a card: it changes no time).
type Kept = Map<string, { key: string; value: unknown }>;
async function detailsOf(board: KitchenBoard, issues: readonly Raw[], openPrs: readonly Raw[], closedPrs: readonly Raw[], read: (path: string) => Promise<unknown>, repository: string, now: number, kept: Kept): Promise<KitchenBoard> {
  const labelsOfTicket = new Map(issues.map((issue) => [issue.number as number, labelsOf(issue)]));
  const mergedAt = new Map(closedPrs.flatMap((pr) => (typeof pr.number === "number" ? [[pr.number, Date.parse(text(pr.merged_at))] as const] : [])));
  const headOfPr = new Map([...openPrs, ...closedPrs].flatMap((pr) => (typeof pr.number === "number" && text(object(pr.head)?.sha) !== "" ? [[pr.number, text(object(pr.head)?.sha)] as const] : [])));
  // What is kept for `key`; else what `readIt` gives, kept too unless it is undefined (a read that failed) or `key` is null.
  const once = async <T>(slot: string, key: string | null, readIt: () => Promise<T | undefined>): Promise<T | undefined> => {
    const had = kept.get(slot);
    if (key !== null && had !== undefined && had.key === key) return had.value as T;
    const value = await readIt();
    if (key !== null && value !== undefined) kept.set(slot, { key, value });
    return value;
  };
  const columns = await Promise.all(
    board.columns.map(async (column) => ({
      ...column,
      cards: await Promise.all(
        column.cards.map(async (card) => {
          if (column.key === "backlog") return card;
          const labels = labelsOfTicket.get(card.ticket) ?? [];
          // The latest time one of the column's labels was put on; for Served, from `taken` to the merge.
          const wanted = column.key === "served" ? [TAKEN] : labelsOfColumn(column.key, labels);
          const sha = card.pr === null ? undefined : headOfPr.get(card.pr.number);
          const [puts, lines] = await Promise.all([
            once(`${repository}#${card.ticket}`, `${column.key}|${labels.filter((label) => !/^prio:/.test(label)).sort().join(",")}|${card.pr?.number ?? ""}`, async () => {
              const timeline = await read(`/repos/${repository}/issues/${card.ticket}/timeline?per_page=100`).catch(() => null);
              if (timeline === null) return undefined;
              return list(timeline).flatMap((event) => (event.event === "labeled" && wanted.includes(text(object(event.label)?.name)) ? [Date.parse(text(event.created_at))] : [])).filter((time) => !Number.isNaN(time));
            }),
            card.pr === null ? null : once(`${repository}!${card.pr.number}`, sha ?? null, async () => {
              const done = object(await read(`/repos/${repository}/pulls/${card.pr!.number}`).catch(() => null));
              return typeof done?.additions === "number" && typeof done.deletions === "number" ? { added: done.additions, removed: done.deletions } : undefined;
            }),
          ]);
          const end = column.key === "served" ? (card.pr === null ? NaN : (mergedAt.get(card.pr.number) ?? NaN)) : now;
          const start = column.key === "served" ? Math.max(...(puts ?? []).filter((time) => time <= end)) : Math.max(...(puts ?? []));
          const plan = column.key === "cooking" && Number.isFinite(start) ? await planOf(read, repository, card.ticket, start) : null;
          const waiting = card.waiting !== undefined && Number.isFinite(start) ? await waitOf(read, repository, card.ticket, start) : null;
          return { ...card, ...(waiting === null ? {} : { waiting }), ...(Number.isFinite(start) && Number.isFinite(end) && end >= start ? { durationMs: end - start } : {}), ...(lines === null || lines === undefined ? {} : { lines }), ...(plan === null ? {} : { plan }) };
        }),
      ),
    })),
  );
  const today = new Set(columns.flatMap(({ key, cards }) => (key === "served" ? cards.filter(({ pr }) => pr !== null && (mergedAt.get(pr.number) ?? 0) >= now - DAY_MS).map(({ ticket }) => ticket) : [])));
  return { ...board, columns: withFacts(columns, today) };
}

// The board, from what GitHub gave: the open issues (pull requests left out), the open pull requests and the closed ones.
// The kitchen's order in each column — priority, then age; Served, the latest merged first. A served ticket is one whose
// issue is closed and whose pull request was merged in the 24 hours before `now`.
// `closedChildren`: for each open epic, how many of its children are closed (read per epic, `readKitchenBoard`). An open epic is
// no card unless parked for the chef; its entry is in `epics`. A child merged on `epic/<n>` is in Served, `notReleased`.
export function boardOf({ issues, openPrs, closedPrs, now, closedChildren = new Map(), blockedBy = new Map() }: { issues: readonly Raw[]; openPrs: readonly Raw[]; closedPrs: readonly Raw[]; now: number; closedChildren?: ReadonlyMap<number, number>; blockedBy?: ReadonlyMap<number, readonly number[]> }): KitchenBoard {
  const open = issues.filter((issue) => issue.pull_request === undefined && typeof issue.number === "number");
  const epicNumbers = new Set(open.filter((issue) => labelsOf(issue).includes(LABELS.epic)).map((issue) => issue.number as number));
  const epicBranch = (pr: Raw): number | null => {
    const n = /^epic\/(\d+)$/.exec(text(object(pr.base)?.ref))?.[1];
    return n === undefined || !epicNumbers.has(Number(n)) ? null : Number(n);
  };
  // The tickets whose pull request is merged on their epic's branch: served, not yet released.
  const unreleased = new Set(closedPrs.flatMap((pr) => (epicBranch(pr) !== null && !Number.isNaN(Date.parse(text(pr.merged_at))) && ticketOfPr(pr) !== null ? [ticketOfPr(pr) as number] : [])));
  const openNumbers = new Set(open.map((issue) => issue.number as number));
  const prOf = new Map<number, { number: number; url: string }>();
  for (const pr of openPrs) {
    const ticket = ticketOfPr(pr);
    if (ticket !== null && typeof pr.number === "number" && !prOf.has(ticket)) prOf.set(ticket, { number: pr.number, url: text(pr.html_url) });
  }
  const columns = new Map<BoardColumnKey, (BoardCard & { order: number })[]>(COLUMNS.map(({ key }) => [key, []]));
  const counts = new Map<number, Pick<BoardEpic, "children" | "done" | "backlog" | "ready" | "cooking" | "pass" | "parked" | "left">>([...epicNumbers].map((n) => [n, { children: closedChildren.get(n) ?? 0, done: closedChildren.get(n) ?? 0, backlog: 0, ready: 0, cooking: 0, pass: 0, parked: 0, left: [] }]));
  for (const issue of open) {
    const labels = labelsOf(issue);
    const ticket = issue.number as number;
    const epic = epicOf(issue.body);
    if (epicNumbers.has(ticket) && !labels.includes(LABEL_PARKED_CHEF)) continue;
    const count = epic === null ? undefined : counts.get(epic);
    if (count !== undefined && ticket !== epic) {
      count.children++;
      const column = columnOf(labels);
      if (unreleased.has(ticket)) count.done++;
      else {
        count[column]++;
        if (column === "backlog" || column === "parked") count.left.push(leftOf(ticket, labels, issue.body, column, openNumbers, blockedBy.get(ticket) ?? []));
      }
    }
    if (unreleased.has(ticket) && !epicNumbers.has(ticket)) continue;
    const column = columnOf(labels);
    // A ready or backlog card the kitchen holds back says which open tickets it waits for: the kitchen's own rule.
    const waits = column === "ready" || column === "backlog" ? waitsFor(text(issue.body), blockedBy.get(ticket) ?? [], openNumbers).filter((n) => n !== ticket) : [];
    const human = labels.includes(LABELS.human) || labels.includes(LABEL_PARKED_CHEF);
    // A ready card the kitchen never takes for its author (runtime/src/shared/trust.ts, #5577); unknown when GitHub gave no association.
    const user = object(issue.user);
    const untrusted = column === "ready" && typeof issue.author_association === "string" && !trustedIssue({ association: issue.author_association, labels, title: text(issue.title), login: text(user?.login), bot: user?.type === "Bot" });
    const action: CardAction | undefined = labels.includes(LABEL_PARKED_CHEF) ? (labels.includes(LABELS.approved) ? "Review and merge" : "Answer") : labels.includes(LABELS.human) ? "See what to do" : undefined;
    const card: BoardCard & { order: number } = {
      ticket,
      size: human ? "large" : (column === "ready" && waits.length === 0) || column === "cooking" || column === "pass" ? "medium" : "small",
      ...(action === undefined ? {} : { action }),
      ...(priority(labels) === 0 ? { urgent: true as const } : {}),
      ...(labels.some((label) => /^prio:\d+$/.test(label)) ? { priority: priority(labels) } : {}),
      ...(column === "parked" && action === undefined ? { waiting: {} } : {}),
      title: text(issue.title),
      ...(summaryOf(issue.body) === undefined ? {} : { summary: summaryOf(issue.body) as string }),
      url: text(issue.html_url),
      tries: triesOf(labels),
      ...(tokensOf(labels) === undefined ? {} : { tokens: tokensOf(labels) as number }),
      pr: prOf.get(ticket) ?? null,
      ...(epic === null || epic === ticket ? {} : { epic }),
      ...(labels.includes(LABEL_PARKED_CHEF) ? { forTheChef: true as const } : {}),
      ...(waits.length === 0 ? {} : { waitsFor: waits }),
      ...(untrusted ? { untrusted: true as const } : {}),
      ...(column === "backlog" && kindOf(labels) !== undefined ? { kind: kindOf(labels) as CardKind } : {}),
      order: priority(labels) * 1e9 + ticket,
    };
    columns.get(column)?.push(card);
  }
  const served = new Map<number, BoardCard & { order: number }>();
  for (const pr of closedPrs) {
    const merged = Date.parse(text(pr.merged_at));
    const ticket = ticketOfPr(pr);
    const onEpic = epicBranch(pr) !== null;
    const mine = ticket === null ? undefined : open.find((issue) => issue.number === ticket);
    if (Number.isNaN(merged) || (!onEpic && merged < now - DAY_MS) || merged > now || ticket === null || (openNumbers.has(ticket) && !(onEpic && mine !== undefined && !epicNumbers.has(ticket))) || typeof pr.number !== "number") continue;
    const known = served.get(ticket);
    if (known !== undefined && -known.order >= merged) continue;
    const url = text(pr.html_url);
    const repo = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/\d+$/.exec(url)?.[1];
    served.set(ticket, { ticket, size: "small", mergedAt: merged, title: text(pr.title).replace(/^#\d+\s*[—-]\s*/, ""), summary: `Merged ${agoOf(now - merged)} ago.`, url: repo === undefined ? "" : `https://github.com/${repo}/issues/${ticket}`, tries: 0, pr: { number: pr.number, url }, ...(onEpic ? { epic: epicBranch(pr) as number, notReleased: true as const } : {}), order: -merged });
  }
  columns.set("served", [...served.values()]);
  const epics: BoardEpic[] = open.filter((issue) => epicNumbers.has(issue.number as number)).map((issue) => {
    const number = issue.number as number;
    const pr = openPrs.find((one) => text(object(one.head)?.ref) === `epic/${number}` && text(object(one.base)?.ref) === "main" && typeof one.number === "number");
    return { number, title: text(issue.title), url: text(issue.html_url), ...(counts.get(number) as NonNullable<ReturnType<typeof counts.get>>), pr: pr === undefined ? null : { number: pr.number as number, url: text(pr.html_url) }, forTheChef: labelsOf(issue).includes(LABEL_PARKED_CHEF), isParked: parked(labelsOf(issue)) };
  });
  return {
    ...(epics.length === 0 ? {} : { epics }),
    columns: withFacts(COLUMNS.map(({ key, title }) => ({
      key,
      title,
      cards: [...(columns.get(key) ?? [])].sort((a, b) => a.order - b.order).map(({ order: _order, ...card }) => card),
    })), new Set()),
  };
}

const PER_PAGE = 100;
const PAGES_AT_MOST = 10;

// Every page of a list, up to `PAGES_AT_MOST`; `until`: stop after a page whose last item says there is nothing further.
async function pages(read: (path: string) => Promise<unknown>, path: string, until?: (last: Raw) => boolean): Promise<Raw[]> {
  const all: Raw[] = [];
  for (let page = 1; page <= PAGES_AT_MOST; page++) {
    const data = await read(`${path}&per_page=${PER_PAGE}&page=${page}`);
    if (!Array.isArray(data)) throw new Error("GitHub's answer is not a list");
    const got = list(data);
    all.push(...got);
    const last = got[got.length - 1];
    if (got.length < PER_PAGE || last === undefined || until?.(last) === true) break;
  }
  return all;
}

async function searchPages(read: (path: string) => Promise<unknown>, path: string): Promise<Raw[]> {
  const all: Raw[] = [];
  for (let page = 1; page <= PAGES_AT_MOST; page++) {
    const got = list(object(await read(`${path}&per_page=${PER_PAGE}&page=${page}`))?.items);
    all.push(...got);
    if (got.length < PER_PAGE) break;
  }
  return all;
}

// The board of a project on the new kitchen, and its open issues (the TODO of the chef reads them). A reading GitHub refuses
// throws: the rail reading says why (read.ts).
export async function readKitchenBoard({ depot: repository, appeler: call, now, kept = new Map() }: { depot: string; appeler: CallGitHub; now: number; kept?: Kept }): Promise<{ board: KitchenBoard; open: OpenIssue[] }> {
  const read = async (path: string) => {
    const answer = await call(path);
    if (answer.status !== 200) throw new Error(`GitHub answered HTTP ${answer.status}`);
    return answer.data;
  };
  const issues = await pages(read, `/repos/${repository}/issues?state=open&sort=created&direction=asc`);
  const openPrs = await pages(read, `/repos/${repository}/pulls?state=open`);
  // Sorted by update, a page whose last pull request is older than the day has nothing merged in the day after it.
  const closedPrs = await pages(read, `/repos/${repository}/pulls?state=closed&sort=updated&direction=desc`, (last) => Date.parse(text(last.updated_at)) < now - DAY_MS);
  const open = issues
    .filter((issue) => issue.pull_request === undefined && typeof issue.number === "number")
    .map((issue) => {
      const assignes = list(issue.assignees).flatMap(({ login }) => (typeof login === "string" ? [login] : []));
      return { ticket: issue.number as number, titre: text(issue.title), url: text(issue.html_url) || `https://github.com/${repository}/issues/${issue.number}`, creee: typeof issue.created_at === "string" ? issue.created_at : null, labels: labelsOf(issue), ...(assignes.length === 0 ? {} : { assignes }) };
    });
  // The epics cost a bounded number of reads, two per open epic and none per card: its closed children (a search of the
  // closed issues naming it, kept to those whose body says `Epic: #n`; no `Epic:` label to list them by) and the pull
  // requests merged on its branch (kept past the day: the child stays served until the epic reaches main).
  const epicNumbers = issues.filter((issue) => issue.pull_request === undefined && typeof issue.number === "number" && labelsOf(issue).includes(LABELS.epic)).map((issue) => issue.number as number);
  const closedChildren = new Map<number, number>();
  const onEpics: Raw[] = [];
  await Promise.all(epicNumbers.map(async (n) => {
    const [found, merged] = await Promise.all([
      searchPages(read, `/search/issues?q=${encodeURIComponent(`repo:${repository} is:issue is:closed "Epic: #${n}" in:body`)}`),
      pages(read, `/repos/${repository}/pulls?state=closed&base=${encodeURIComponent(`epic/${n}`)}`),
    ]);
    closedChildren.set(n, found.filter((one) => epicOf(one.body) === n && one.state_reason !== "not_planned" && one.number !== n).length);
    onEpics.push(...merged);
  }));
  const allClosed = [...closedPrs, ...onEpics.filter((pr) => !closedPrs.some((one) => one.number === pr.number))];
  // GitHub's "blocked by" links: the list tells how many an issue has (`issue_dependencies_summary`), so only an issue that has
  // one is read — never a card without. Kept while the issue is not updated.
  const blockedBy = new Map<number, number[]>();
  await Promise.all(issues.filter((issue) => issue.pull_request === undefined && typeof issue.number === "number" && ["backlog", "ready"].includes(columnOf(labelsOf(issue))) && Number(object(issue.issue_dependencies_summary)?.blocked_by) > 0).map(async (issue) => {
    const ticket = issue.number as number;
    const slot = `${repository}~${ticket}`;
    const key = `blocked|${text(issue.updated_at)}`;
    const had = kept.get(slot);
    let numbers = had !== undefined && had.key === key ? (had.value as number[]) : undefined;
    if (numbers === undefined) {
      const answer = await read(`/repos/${repository}/issues/${ticket}/dependencies/blocked_by?per_page=${PER_PAGE}`).catch(() => null);
      if (!Array.isArray(answer)) return;
      numbers = list(answer).flatMap((one) => (one.state === "open" && typeof one.number === "number" ? [one.number] : []));
      if (text(issue.updated_at) !== "") kept.set(slot, { key, value: numbers });
    }
    blockedBy.set(ticket, numbers);
  }));
  const bare = boardOf({ issues, openPrs, closedPrs: allClosed, now, closedChildren, blockedBy });
  return { board: await detailsOf(bare, issues, openPrs, allClosed, read, repository, now, kept), open };
}

// How each field of a card crosses the main process: one reader per field of `BoardCard`, and the type has no field left out
// (`-?` and no extra key), so a new field that has no reader here does not compile — it can no longer vanish between the main
// process and the view. A reader gives `undefined` for a value it does not take: an optional field is then
// left out, a required one (`REQUIRED_CARD_FIELDS`) refuses the card.
const tag = (value: unknown): CardTag | undefined => {
  const one = object(value);
  return typeof one?.text === "string" ? { text: one.text, ...(one.yellow === true ? { yellow: true as const } : {}) } : undefined;
};
const link = (value: unknown): { number: number; url: string } | undefined => {
  const one = object(value);
  return typeof one?.number === "number" && typeof one.url === "string" ? { number: one.number, url: one.url } : undefined;
};
export const CARD_READERS: { [K in keyof Required<BoardCard>]: (value: unknown) => BoardCard[K] | undefined } = {
  ticket: (v) => (typeof v === "number" ? v : undefined),
  title: (v) => (typeof v === "string" ? v : undefined),
  url: (v) => (typeof v === "string" ? v : undefined),
  tries: (v) => (typeof v === "number" ? v : undefined),
  pr: (v) => (v === null ? null : link(v)),
  tokens: (v) => (typeof v === "number" ? v : undefined),
  forTheChef: (v) => (v === true ? true : undefined),
  untrusted: (v) => (v === true ? true : undefined),
  waitsFor: (v) => (Array.isArray(v) && v.length > 0 && v.every((n) => typeof n === "number") ? (v as number[]) : undefined),
  durationMs: (v) => (typeof v === "number" ? v : undefined),
  lines: (v) => { const one = object(v); return typeof one?.added === "number" && typeof one.removed === "number" ? { added: one.added, removed: one.removed } : undefined; },
  epic: (v) => (typeof v === "number" ? v : undefined),
  notReleased: (v) => (v === true ? true : undefined),
  mergedAt: (v) => (typeof v === "number" ? v : undefined),
  size: (v) => (v === "large" || v === "medium" || v === "small" ? v : undefined),
  action: (v) => (typeof v === "string" ? (v as CardAction) : undefined),
  urgent: (v) => (v === true ? true : undefined),
  fact: (v) => tag(v) ?? (object(v) === null ? undefined : { text: "" }),
  facts: (v) => (Array.isArray(v) ? v.flatMap((one: unknown) => tag(one) ?? []) : undefined),
  summary: (v) => (typeof v === "string" ? v : undefined),
  kind: (v) => (v === "idea" || v === "bug" || v === "need" || v === "information" ? v : undefined),
  priority: (v) => (typeof v === "number" ? v : undefined),
  waiting: (v) => {
    const one = object(v);
    if (one === null) return undefined;
    const said = (key: string) => (typeof one[key] === "string" ? { [key]: one[key] as string } : {});
    return { ...said("who"), ...said("what"), ...said("followUp") };
  },
  plan: (v) => {
    const steps = (Array.isArray(v) ? v : []).flatMap((one: unknown) => { const step = object(one); return typeof step?.text === "string" && ["done", "doing", "next"].includes(text(step.state)) ? [{ text: step.text, state: step.state as PlanStep["state"] }] : []; });
    return Array.isArray(v) && steps.length === v.length && steps.length > 0 ? steps : undefined;
  },
};
const REQUIRED_CARD_FIELDS: readonly (keyof BoardCard)[] = ["ticket", "title", "url", "tries", "pr"];
// A card as the view may read it, or null when a required field is missing or the size is not one of the three.
const cardRead = (value: unknown): BoardCard | null => {
  const raw = object(value) ?? {};
  const card: Record<string, unknown> = {};
  for (const [field, reader] of Object.entries(CARD_READERS) as [keyof BoardCard, (v: unknown) => unknown][]) {
    const got = reader(raw[field]);
    if (got !== undefined) card[field] = got;
    else if (REQUIRED_CARD_FIELDS.includes(field) || (field === "size" && raw.size !== undefined)) return null;
  }
  return card as BoardCard;
};

// `kitchenBoard`, from the root of `facts` (facts.ts, `comprendre`): nothing malformed sets it — the view then draws the
// rail it reads, never a made-up board.
export function boardOfFacts(value: unknown): { kitchenBoard?: KitchenBoard } {
  const columns = object(value)?.columns;
  if (!Array.isArray(columns) || columns.length !== COLUMNS.length) return {};
  const read = columns.map((column: unknown, rank) => {
    const { key, title, cards } = object(column) ?? {};
    if (key !== COLUMNS[rank]?.key || typeof title !== "string" || !Array.isArray(cards)) return null;
    const good = cards.flatMap((card: unknown) => cardRead(card) ?? []);
    return good.length === cards.length ? { key: key as BoardColumnKey, title, cards: good } : null;
  });
  if (!read.every((column) => column !== null)) return {};
  const given = object(value)?.epics;
  if (given === undefined) return { kitchenBoard: { columns: read as BoardColumn[] } };
  if (!Array.isArray(given)) return {};
  const epics = given.flatMap((one: unknown) => {
    const { number, title, url, children, done, backlog, ready, cooking, pass, parked, left, pr, forTheChef, isParked } = object(one) ?? {};
    const prRead = pr === null ? null : object(pr);
    const prOk = pr === null || (prRead !== null && typeof prRead.number === "number" && typeof prRead.url === "string");
    if (typeof number !== "number" || typeof title !== "string" || typeof url !== "string" || typeof forTheChef !== "boolean" || typeof isParked !== "boolean" || !prOk || [children, done, backlog, ready, cooking, pass, parked].some((n) => typeof n !== "number")) return [];
    const reasons = ["human", "depends", "parked", "idle"];
    if (!Array.isArray(left) || !left.every((l) => typeof object(l)?.ticket === "number" && reasons.includes(text(object(l)?.why)) && (object(l)?.on === undefined || typeof object(l)?.on === "number"))) return [];
    return [{ number, title, url, children, done, backlog, ready, cooking, pass, parked, left: left.map((l) => { const { ticket, why, on } = object(l) as Raw; return { ticket, why, ...(typeof on === "number" ? { on } : {}) }; }), pr: prRead === null ? null : { number: prRead.number as number, url: prRead.url as string }, forTheChef, isParked } as BoardEpic];
  });
  return epics.length === given.length ? { kitchenBoard: { columns: read as BoardColumn[], ...(epics.length === 0 ? {} : { epics }) } } : {};
}
