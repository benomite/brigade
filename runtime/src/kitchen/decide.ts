// The kitchen's whole policy, as one pure function: from what GitHub says and which agents run, the
// gestures of this turn. No memory: a restarted kitchen reads the same state and decides the same thing.
// Spec: docs/superpowers/specs/2026-11-26-agents-in-prompts.md.
import { epicInTheWay, epicPlaces } from "../epic-places.ts";
import { LABELS } from "../shared/labels.ts";
export type Checks = "pending" | "success" | "failure" | "none";
export type Issue = {
  number: number;
  title: string;
  labels: string[];
  trusted: boolean; // Its author has write access to the repository, or a writer labelled it `accepted`.
  dependsOn: number[]; // Open issues it waits for (`Depends on #N` in its body).
  epic?: number; // The epic it was split from (`Epic: #N` in its body).
  split?: boolean; // An epic the manager split (a `Split by the manager into` comment).
  children?: number[]; // The tickets its split comment names: one no longer open is closed: the epic has started.
  author?: string; comments?: number; saidAt?: number; // Who opened it, how many comments it has and when the last was posted: the kitchen closes only its own alert nobody answered (no-ci.ts); a red CI with no word since is never left in the pass (#6139).
  zones?: string[]; // The folders an epic's tickets write (`Zones: a, b` in its body): epics whose zones do not cross cook side by side (epic-places.ts).
  tools?: string[]; // The project tools it needs (`Tools: a, b` in its body): a station lacking one's secret or capability does not take it (ticket-tools.ts).
  closing?: boolean; // A closing ticket (shared/closing.ts): its pull request must remove more than it adds.
};

export type PullRequest = {
  number: number;
  issue: number;
  checks: Checks;
  failing: string[]; // The failing checks by name, when `checks` is "failure".
  conflicting: boolean;
  branch?: string; // Its head branch, when the code host says it (a ticket delivered before #6342 is on `cook/<n>-github`).
  head?: string; redAt?: number; // Its head commit: a new head gets its own ten minutes to start a CI (no-ci.ts); and when its red CI ended.
  suite?: boolean; // Pending only because a GitHub Actions check suite reads unfinished (not a commit status, not a check run): stuck-ci.ts may read the runs instead.
};

// `publishing`: tickets whose finished delivery waits to be published (kept-deliveries.ts): never taken, never requeued.
// `heldReviews`: reviews that just failed to start; they take no place of the pass until they are tried again.
export type Running = { cooks: number[]; passes: number[]; manager: boolean; supervisor: boolean; publishing?: number[]; heldReviews?: number[] };
type Context = {
  places: number;
  running: Running;
  now: number;
  lastSupervisor: number;
  supervisorEveryMs: number;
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
// A delivery with no test verdict (CI unfinished, or none) is neither judged nor merged.
export const unjudged = (pr: PullRequest) => pr.checks === "pending" || pr.checks === "none";
export const redReason = ({ failing }: { failing: string[] }) => `the CI is red: ${failing.slice(0, 5).join(", ") || "a check failed"}${failing.length > 5 ? ` and ${failing.length - 5} more` : ""}`;
export const TRIES_MAX = 3;
export const SILENCE_MS = 5 * 60_000;
export const silent = (issue: Issue, pr: PullRequest, now: number) => now - (pr.redAt ?? now) >= SILENCE_MS && (issue.saidAt ?? 0) < (pr.redAt ?? 0); // A red CI no comment followed for 5 minutes goes back, no more waiting on its base or a rerun (#6139).
export const has = (issue: Issue, label: string) => issue.labels.includes(label);
// The old process's waiting labels still mean parked.
const LEGACY_PARKED = new Set(["waiting", "chef-todo", "blocked-on-human"]);
export const isParked = (issue: Issue) => issue.labels.some((label) => label === LABELS.parked || label.startsWith(`${LABELS.parked}:`) || LEGACY_PARKED.has(label));
export const triesOf = (labels: readonly string[]): number => Math.max(0, ...labels.filter((label) => /^try:\d+$/.test(label)).map((label) => Number(label.slice(4))));
export const priority = (issue: Issue): number => {
  const label = issue.labels.find((name) => /^prio:\d+$/.test(name));
  return label === undefined ? 9 : Number(label.slice(5));
};
export const byPriorityThenAge = (a: Issue, b: Issue) => priority(a) - priority(b) || a.number - b.number;
// In the backlog and free to move: no agent holds it, nothing waits on it.
export const free = (issue: Issue, open: ReadonlySet<number>) =>
  issue.trusted && !has(issue, LABELS.taken) && !has(issue, LABELS.inPass) && !isParked(issue) && !has(issue, LABELS.idea) && !has(issue, LABELS.epic) && !has(issue, LABELS.human) && issue.dependsOn.every((n) => !open.has(n));

export function decide(issues: readonly Issue[], prs: readonly PullRequest[], context: Context): Action[] {
  const actions: Action[] = [];
  const open = new Set(issues.map((issue) => issue.number));
  const cooking = new Set(context.running.cooks);
  const publishing = new Set(context.running.publishing ?? []);
  const reviewing = new Set(context.running.passes), held = new Set(context.running.heldReviews ?? []);
  const prOf = new Map(prs.map((pr) => [pr.issue, pr]));

  // The pass: every delivery whose CI is complete is judged; a red or conflicting one goes back to a
  // cook without a review. A full pass never blocks a take.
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
    else if (pr.conflicting) actions.push({ kind: "send-back", issue: issue.number, reason: "its branch conflicts with the base branch", counts: false });
    else if (pr.checks === "failure") actions.push({ kind: "send-back", issue: issue.number, reason: redReason(pr), counts: true });
    // Nothing in the pass waits for another ticket: a hold on one (the repair of its proof tool, #6127) deadlocked it with the repair of main (#6166).
    else if (!unjudged(pr) && !held.has(issue.number)) actions.push({ kind: "review", issue: issue.number, pr: pr.number });
  }

  // An approved pull request waiting for the chef's merge that stops being mergeable goes back to a cook.
  for (const issue of issues.filter((one) => has(one, LABELS.parkedChef) && has(one, LABELS.approved)).sort(byPriorityThenAge)) {
    if (prOf.get(issue.number)?.conflicting !== true) continue;
    if (!has(issue, LABELS.epic)) actions.push({ kind: "send-back", issue: issue.number, reason: "its branch conflicts with the base branch", counts: false });
    else if (epicBlock(issue, prOf.get(issue.number), issues) !== "") actions.push({ kind: "epic-child", epic: issue.number, reason: epicBlock(issue, prOf.get(issue.number), issues) });
  }

  // An approved epic the chef answered (no longer parked) is merged by a take, or judged again.
  for (const issue of issues.filter((one) => has(one, LABELS.epic) && has(one, LABELS.approved) && !isParked(one) && prOf.has(one.number))) actions.push({ kind: "take", issue: issue.number });
  // A ticket marked taken that no cook of this kitchen holds lost its cook.
  for (const issue of issues) if (has(issue, LABELS.taken) && !cooking.has(issue.number) && !publishing.has(issue.number)) actions.push({ kind: "requeue", issue: issue.number, reason: "its cook is gone" });

  // Takes: the top of the backlog, while places are free, from the epics that hold a place.
  const epics = epicPlaces(issues, prs);
  const ready = issues.filter((issue) => has(issue, LABELS.ready) && free(issue, open) && !publishing.has(issue.number) && !epics.waits.has(issue.number)).sort(byPriorityThenAge);
  const places = Math.max(0, context.places - cooking.size);
  for (const issue of ready.slice(0, places)) actions.push({ kind: "take", issue: issue.number });

  // The manager calibrates, splits or parks the next ones when few are ready.
  const uncalibrated = issues.filter((issue) => !has(issue, LABELS.ready) && free(issue, open)).sort(byPriorityThenAge);
  // First the top epic not yet split (never a split one), whole, once no epic of its group whose zones cross its own is cooked; until then it is never asked.
  // One with no `Zones:` line is asked once beside cooked epics whose zones are all known: its split says its zones, which the kitchen writes in its body.
  const unsplit = issues.filter((issue) => issue.trusted && has(issue, LABELS.epic) && issue.split !== true && !isParked(issue) && !has(issue, LABELS.human) && !has(issue, LABELS.idea) && !epicInTheWay(issues, { ...issue, zones: issue.zones ?? [] })).sort(byPriorityThenAge);
  const asked = [...unsplit.slice(0, 1), ...uncalibrated].slice(0, 5);
  if (!context.running.manager && ready.length - places < context.places && asked.length > 0) actions.push({ kind: "manager", issues: asked.map((issue) => issue.number) });

  if (!context.running.supervisor && context.now - context.lastSupervisor >= context.supervisorEveryMs) actions.push({ kind: "supervisor" });
  return actions;
}

export const epicBlock = (epic: Issue, pr: PullRequest | undefined, issues: readonly Issue[]): string =>
  issues.some((one) => one.epic === epic.number) ? "" : pr?.conflicting === true ? "its branch conflicts with main" : pr?.checks === "failure" ? redReason(pr) : "";
