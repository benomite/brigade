// The kitchen's agents on a project, for the Agents tab: each of the five (manager, cook, pass, supervisor, closer), what it
// is for, what it does now and its last actions, read from GitHub alone. What it does now comes from the board: a ticket
// `taken` has a cook, a ticket `in-pass` has the pass, since the label was put on; an open closing issue has the closer. What
// it did comes from what the agents leave on GitHub: their signed comments (`The kitchen's supervisor: …`), the labels they
// put on (`taken`, `in-pass`, `model:…`), the issues they open and the pull requests merged. Nothing is read from the station
// and nothing is launched; an agent with nothing at work is idle since its last action read, except the closer, which shows its last closing issue and why it cannot run.
import type { KitchenBoard } from "./board/kitchen-board.ts";
import type { CallGitHub } from "./board/client.ts";
import { TRUSTED } from "../../runtime/src/shared/trust.ts";
import { LABELS } from "../../runtime/src/shared/labels.ts";
import { REFUSED } from "../../runtime/src/shared/design/decisions.ts";

export type AgentName = "manager" | "cook" | "pass" | "supervisor" | "closer";
// A ticket an agent is on now; `station`, the computer's name for a project that cooks here only.
export type Work = { ticket: number; since: string | null; station: string | null; url: string };
// One thing an agent did, in plain words, dated, with the ticket it links to.
export type Action = { at: string; ticket: number; words: string; url: string };
// The closer's own line: its last closing issue, and why it cannot run (`reason`, as its station says it) or that no station serves the project.
export type CloserState = { last: { ticket: number; at: string; url: string } | null; station: boolean; reason: string | null };
export type Agent = { agent: AgentName; purpose: string; now: Work[]; idleSince: string | null; actions: Action[]; closer?: CloserState };
export type Agents = { agents: Agent[] };

export const PURPOSES: Readonly<Record<AgentName, string>> = {
  manager: "Qualifies each new ticket for a cook, or splits a big one into an epic.",
  cook: "Does the work of one ticket and delivers it as a pull request.",
  pass: "Reviews each delivery, then merges it or sends it back to a cook.",
  supervisor: "Looks over the whole kitchen every fifteen minutes and unblocks what is stuck.",
  closer: "Opens a closing issue that prunes dead code and duplicates.",
};
const NAMES = Object.keys(PURPOSES) as AgentName[];
// About the last five actions of each agent.
export const LAST = 5;

type Options = {
  // The computer's station: its name, shown for a project that cooks here only.
  station: string;
  cooksHere: boolean;
  board: () => Promise<{ lu: true; faits: { kitchenBoard?: KitchenBoard } } | { lu: false; raison: string }>;
  // The project's repository, `owner/name`, and its reads (conditional: a re-read of what did not change is free).
  repository: string;
  call: CallGitHub;
  now: () => number;
  // What this computer's station says of the project's closer (`en-service`): whether it serves the project, and why the closer opens no issue.
  closerSaid?: () => { serves: boolean; reason: string | null };
};

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const dated = (value: unknown): string | null => (Number.isNaN(Date.parse(text(value))) ? null : new Date(text(value)).toISOString());
const trusted = (one: Raw) => TRUSTED.has(text(one.author_association));

async function read(call: CallGitHub, path: string): Promise<unknown> {
  const answer = await call(path);
  if (answer.status !== 200) throw new Error(`GitHub answered HTTP ${answer.status} to ${path}`);
  return answer.data;
}
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(object) : []);

// What one action is, before its ticket's link and date: who did it, on which ticket, in words.
type Did = { agent: AgentName; words: string; pr?: number };

// The signed words of the manager and the supervisor (runtime/src/kitchen/agents.ts, split.ts), of the pass's verdicts and of
// a cook's last answer (runtime/src/kitchen/kitchen.ts, chef-approval.ts), in plain words.
export function ofComment(body: string, n: number): Did | null {
  const signed = /^The kitchen's (manager|supervisor): ([\s\S]*)$/.exec(body);
  if (signed !== null) {
    const [agent, rest] = [signed[1] as AgentName, signed[2] ?? ""];
    const split = /^split into ((?:#\d+(?:, )?)+)/.exec(rest);
    const aside = /^this ticket must be split, but epic #(\d+)/.exec(rest);
    const words = split !== null ? `split #${n} into ${split[1]}`
      : aside !== null ? `set #${n} aside until epic #${aside[1]} is done`
      : rest.startsWith("Parked for the chef:") ? `parked #${n} for the chef`
      : /^Parked\b/.test(rest) ? `parked #${n}`
      : rest.startsWith("Closed:") ? `closed #${n}`
      : rest.startsWith("Seen again.") ? `said kitchen defect #${n} was seen again`
      : `commented on #${n}`;
    return { agent, words };
  }
  const approves = /^The pass approves PR #(\d+), but /.exec(body);
  if (approves !== null) return { agent: "pass", words: `approved PR #${approves[1]} of #${n}, for the chef to merge`, pr: Number(approves[1]) };
  if (body.startsWith("Sent back to a cook") && body.includes(REFUSED)) return { agent: "pass", words: `sent #${n} back to a cook` };
  if (body.startsWith("Parked for the chef by its cook:")) return { agent: "cook", words: `asked the chef about #${n}` };
  if (body.startsWith("Parked for the supervisor by its cook:")) return { agent: "cook", words: `was stuck on #${n}` };
  if (body.startsWith("Already done, according to its cook")) return { agent: "cook", words: `said #${n} was already done` };
  return null;
}

// The labels only an agent's step puts on: a cook takes the ticket, a cook delivers it to the pass, the manager qualifies it.
export function ofLabel(label: string, n: number): Did | null {
  if (label === LABELS.taken) return { agent: "cook", words: `took #${n}` };
  if (label === LABELS.inPass) return { agent: "cook", words: `delivered #${n} to the pass` };
  const model = /^model:(\w+)$/.exec(label);
  return model === null ? null : { agent: "manager", words: `qualified #${n} for ${model[1]}` };
}

// A closing issue: the closer's mark in its body, or its title (`Closing pass on …`).
const isClosing = (issue: Raw) => /<!--\s*brigade:fermeture\b/.test(text(issue.body)) || /^Closing pass\b/.test(text(issue.title));
// An issue an agent opened says so on its last line (runtime/src/kitchen/agents.ts, kitchen-defect.ts).
function ofIssue(issue: Raw, n: number): Did | null {
  if (isClosing(issue)) return { agent: "closer", words: `opened closing issue #${n}` };
  const opened = /(Opened|Filed) by the kitchen's (manager|supervisor)\.\s*$/.exec(text(issue.body));
  return opened === null ? null : { agent: opened[2] as AgentName, words: opened[1] === "Filed" ? `filed kitchen defect #${n}` : `opened #${n}` };
}

const numberOfUrl = (url: unknown) => Number(/\/issues\/(\d+)$/.exec(text(url))?.[1] ?? Number.NaN);
// The ticket a kitchen pull request delivers: its title starts `#<n> — ` (runtime/src/kitchen/github.ts, `openPr`).
const ticketOfTitle = (title: unknown) => Number(/^#(\d+) — /.exec(text(title))?.[1] ?? Number.NaN);

export async function readTheAgents({ station, cooksHere, board, repository, call, now, closerSaid }: Options): Promise<Agents> {
  const base = `/repos/${repository}`;
  const closingQuery = encodeURIComponent(`repo:${repository} is:issue "Closing pass" in:title`);
  const [readOne, comments, events, issues, closings] = await Promise.all([
    board(),
    read(call, `${base}/issues/comments?sort=created&direction=desc&per_page=100`),
    read(call, `${base}/issues/events?per_page=100`),
    read(call, `${base}/issues?state=all&sort=updated&direction=desc&per_page=100`),
    read(call, `/search/issues?q=${closingQuery}&sort=created&order=desc&per_page=${LAST}`),
  ]);
  if (!readOne.lu) throw new Error(readOne.raison);
  const url = (n: number) => `https://github.com/${repository}/issues/${n}`;
  const done: Array<Did & { at: string; ticket: number }> = [];
  const add = (did: Did | null, at: string | null, ticket: number) => {
    if (did !== null && at !== null && Number.isSafeInteger(ticket) && ticket > 0) done.push({ ...did, at, ticket });
  };
  for (const one of list(comments).filter(trusted)) {
    const n = numberOfUrl(one.issue_url);
    add(ofComment(text(one.body), n), dated(one.created_at), n);
  }
  for (const one of list(events).filter((event) => event.event === "labeled")) {
    const n = Number(object(one.issue).number);
    add(ofLabel(text(object(one.label).name), n), dated(one.created_at), n);
  }
  // A pull request the chef merges was approved by the pass for the chef: that approval is the pass's action, not the merge.
  const forTheChef = new Set(done.flatMap(({ pr }) => (pr === undefined ? [] : [pr])));
  const opened = [...list(issues), ...list(object(closings).items)].filter((one, at, all) => trusted(one) && all.findIndex((other) => other.number === one.number) === at);
  for (const one of opened) {
    const n = Number(one.number);
    const merged = dated(object(one.pull_request).merged_at);
    if (merged !== null && !forTheChef.has(n)) add({ agent: "pass", words: `merged PR #${n} of #${ticketOfTitle(one.title)}` }, merged, ticketOfTitle(one.title));
    else if (one.pull_request === undefined) add(ofIssue(one, n), dated(one.created_at), n);
  }
  const columns = readOne.faits.kitchenBoard?.columns ?? [];
  const workOf = (key: string): Work[] =>
    (columns.find((column) => column.key === key)?.cards ?? []).map((card) => ({ ticket: card.ticket, since: card.durationMs === undefined ? null : new Date(now() - card.durationMs).toISOString(), station: cooksHere ? station : null, url: card.url }));
  const closing = opened.filter((one) => one.pull_request === undefined && one.state === "open" && isClosing(one)).map((one) => ({ ticket: Number(one.number), since: dated(one.created_at), station: null, url: url(Number(one.number)) }));
  const nowOf: Record<AgentName, Work[]> = { manager: [], cook: workOf("cooking"), pass: workOf("pass"), supervisor: [], closer: closing };
  const lastClosing = opened.filter((one) => one.pull_request === undefined && isClosing(one)).toSorted((a, b) => Number(b.number) - Number(a.number)).map((one) => ({ ticket: Number(one.number), at: dated(one.created_at), url: url(Number(one.number)) })).find((one): one is { ticket: number; at: string; url: string } => one.at !== null) ?? null;
  const said = closerSaid?.() ?? { serves: false, reason: null };
  const closer: CloserState = { last: lastClosing, station: said.serves, reason: said.serves ? said.reason : null };
  return {
    agents: NAMES.map((agent) => {
      const actions = done.filter((one) => one.agent === agent).toSorted((a, b) => b.at.localeCompare(a.at)).slice(0, LAST).map(({ at, ticket, words }) => ({ at, ticket, words, url: url(ticket) }));
      return { agent, purpose: PURPOSES[agent], now: nowOf[agent], idleSince: nowOf[agent].length === 0 ? (actions[0]?.at ?? null) : null, actions, ...(agent === "closer" ? { closer } : {}) };
    }),
  };
}
