import { epicInTheWay, epicPlaces } from "../epics/index.ts";
import { LABELS } from "../shared/index.ts";
export type Checks = "pending" | "success" | "failure" | "none";
export type Issue = {
  number: number;
  title: string;
  labels: string[];
  trusted: boolean;
  dependsOn: number[];
  dependsOnPulls?: number[];
  epic?: number;
  split?: boolean;
  children?: number[];
  author?: string; comments?: number; saidAt?: number;
  zones?: string[];
  tools?: string[];
  closing?: boolean;
};

export type PullRequest = {
  number: number;
  issue: number;
  checks: Checks;
  failing: string[];
  conflicting: boolean;
  branch?: string;
  head?: string; redAt?: number;
  suite?: boolean;
};

export type Running = { cooks: number[]; passes: number[]; manager: boolean; supervisor: boolean; publishing?: number[]; heldReviews?: number[] };
type Context = {
  places: number;
  running: Running;
  now: number;
  lastSupervisor: number;
  supervisorEveryMs: number;
  served?: ReadonlySet<number>;
};

export type Action =
  | { kind: "take"; issue: number }
  | { kind: "review"; issue: number; pr: number }
  | { kind: "send-back"; issue: number; reason: string; counts: boolean }
  | { kind: "requeue"; issue: number; reason: string }
  | { kind: "epic-child"; epic: number; reason: string }
  | { kind: "manager"; issues: number[] }
  | { kind: "supervisor" };

export { LABELS };
export const unjudged = (pr: PullRequest) => pr.checks === "pending" || pr.checks === "none";
export const redReason = ({ failing }: { failing: string[] }) => `the CI is red: ${failing.slice(0, 5).join(", ") || "a check failed"}${failing.length > 5 ? ` and ${failing.length - 5} more` : ""}`;
export const TRIES_MAX = 3;
export const SILENCE_MS = 5 * 60_000;
export const silent = (issue: Issue, pr: PullRequest, now: number) => now - (pr.redAt ?? now) >= SILENCE_MS && (issue.saidAt ?? 0) < (pr.redAt ?? 0);
export const has = (issue: Issue, label: string) => issue.labels.includes(label);
const LEGACY_PARKED = new Set(["waiting", "chef-todo", "blocked-on-human"]);
export const isParked = (issue: Issue) => issue.labels.some((label) => label === LABELS.parked || label.startsWith(`${LABELS.parked}:`) || LEGACY_PARKED.has(label));
export const triesOf = (labels: readonly string[]): number => Math.max(0, ...labels.filter((label) => /^try:\d+$/.test(label)).map((label) => Number(label.slice(4))));
export const lastReviewRound = (issue: Issue) => triesOf(issue.labels) + 1 >= TRIES_MAX;
export const priority = (issue: Issue): number => {
  const label = issue.labels.find((name) => /^prio:\d+$/.test(name));
  return label === undefined ? 9 : Number(label.slice(5));
};
export const byPriorityThenAge = (a: Issue, b: Issue) => priority(a) - priority(b) || a.number - b.number;
export const waitingOn = (issue: Issue, open: ReadonlySet<number>) => issue.dependsOn.filter((n) => open.has(n) || issue.dependsOnPulls?.includes(n));
export const free = (issue: Issue, open: ReadonlySet<number>) =>
  issue.trusted && !has(issue, LABELS.taken) && !has(issue, LABELS.inPass) && !isParked(issue) && !has(issue, LABELS.idea) && !has(issue, LABELS.epic) && !has(issue, LABELS.human) && waitingOn(issue, open).length === 0;

export function decide(all: readonly Issue[], prs: readonly PullRequest[], context: Context): Action[] {
  const actions: Action[] = [];
  const open = new Set(all.map((issue) => issue.number)), issues = all.filter((issue) => context.served?.has(issue.number) !== true);
  const cooking = new Set(context.running.cooks);
  const publishing = new Set(context.running.publishing ?? []);
  const reviewing = new Set(context.running.passes), held = new Set(context.running.heldReviews ?? []);
  const prOf = new Map(prs.map((pr) => [pr.issue, pr]));

  for (const issue of issues.filter((one) => has(one, LABELS.inPass)).sort(byPriorityThenAge)) {
    if (reviewing.has(issue.number)) continue;
    const pr = prOf.get(issue.number);
    if (has(issue, LABELS.epic)) {
      const block = epicBlock(issue, pr, issues);
      if (block !== "") actions.push({ kind: "epic-child", epic: issue.number, reason: block });
      else if (pr !== undefined && !unjudged(pr) && !issues.some((one) => one.epic === issue.number) && !held.has(issue.number)) actions.push({ kind: "review", issue: issue.number, pr: pr.number });
      continue;
    }
    if (pr === undefined) actions.push({ kind: "requeue", issue: issue.number, reason: "it is in pass with no open pull request" });
    else if (pr.conflicting) actions.push(conflicting(issue));
    else if (pr.checks === "failure") actions.push({ kind: "send-back", issue: issue.number, reason: redReason(pr), counts: true });
    else if (!unjudged(pr) && !held.has(issue.number)) actions.push({ kind: "review", issue: issue.number, pr: pr.number });
  }

  for (const issue of issues.filter((one) => has(one, LABELS.parkedChef) && has(one, LABELS.approved) && prOf.get(one.number)?.conflicting === true).sort(byPriorityThenAge)) {
    const block = epicBlock(issue, prOf.get(issue.number), issues);
    if (!has(issue, LABELS.epic)) actions.push(conflicting(issue));
    else if (block !== "") actions.push({ kind: "epic-child", epic: issue.number, reason: block });
  }

  for (const issue of issues.filter((one) => has(one, LABELS.epic) && has(one, LABELS.approved) && !isParked(one) && prOf.has(one.number))) actions.push({ kind: "take", issue: issue.number });
  for (const issue of issues) if (has(issue, LABELS.taken) && !cooking.has(issue.number) && !publishing.has(issue.number)) actions.push({ kind: "requeue", issue: issue.number, reason: "its cook is gone" });

  const epics = epicPlaces(issues, prs);
  const ready = issues.filter((issue) => has(issue, LABELS.ready) && free(issue, open) && !publishing.has(issue.number) && !epics.waits.has(issue.number)).sort(byPriorityThenAge);
  const places = Math.max(0, context.places - cooking.size);
  for (const issue of ready.slice(0, places)) actions.push({ kind: "take", issue: issue.number });

  const uncalibrated = issues.filter((issue) => !has(issue, LABELS.ready) && free(issue, open)).sort(byPriorityThenAge);
  const unsplit = issues.filter((issue) => issue.trusted && has(issue, LABELS.epic) && issue.split !== true && !isParked(issue) && !has(issue, LABELS.human) && !has(issue, LABELS.idea) && !epicInTheWay(issues, { ...issue, zones: issue.zones ?? [] })).sort(byPriorityThenAge);
  const asked = [...unsplit.slice(0, 1), ...uncalibrated].slice(0, 5);
  if (!context.running.manager && ready.length - places < context.places && asked.length > 0) actions.push({ kind: "manager", issues: asked.map((issue) => issue.number) });

  if (!context.running.supervisor && context.now - context.lastSupervisor >= context.supervisorEveryMs) actions.push({ kind: "supervisor" });
  return actions;
}

const conflicting = (issue: Issue): Action => ({ kind: "send-back", issue: issue.number, reason: "its branch conflicts with the base branch", counts: false });
export const epicBlock = (epic: Issue, pr: PullRequest | undefined, issues: readonly Issue[]): string =>
  issues.some((one) => one.epic === epic.number) ? "" : pr?.conflicting === true ? "its branch conflicts with main" : pr?.checks === "failure" ? redReason(pr) : "";
