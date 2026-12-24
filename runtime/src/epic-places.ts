// The places of epics, read by decide.ts, the kitchen's log of waiting tickets and the manager's split. Pure, with no I/O, like decide.ts.
import { byPriorityThenAge, free, has, isParked, LABELS, priority, type Issue, type PullRequest } from "./kitchen/decide.ts";

// One epic at a time, plus one prio:0 epic. An epic holds its group's place from its split until it is closed or parked,
// even when its open children all wait: an approved epic waiting for the chef's merge (`parked:chef` and `approved`) holds
// it only while its pull request conflicts, so the child that fixes it starts; mergeable, it waits for the chef and holds nothing (#5888). An epic not yet split holds none. The place goes first to an epic
// whose final pull request is open, then to one with a child closed (`children`: it may be between two children), then to
// one with a child under way (taken, in pass, or with a pull request), then by priority and age. A free child of another
// open epic waits for the place (`waits`: the epic it waits for), unless its pull request is open (started work finishes)
// or a child of the holder waits for it, through its `Depends on`: two epics never wait for each other.
export const groupOf = (issue: Issue) => (priority(issue) === 0 ? 0 : 1);
const unfinished = (epic: Issue, issues: readonly Issue[]) =>
  epic.trusted && has(epic, LABELS.epic) && (!isParked(epic) || (has(epic, LABELS.parkedChef) && has(epic, LABELS.approved))) && !has(epic, LABELS.human) && !has(epic, LABELS.idea) && (epic.split === true || issues.some((one) => one.epic === epic.number));
function holdingEpics(issues: readonly Issue[], prs: readonly PullRequest[]) {
  const open = new Set(issues.map((one) => one.number)), started = new Set(prs.map((pr) => pr.issue));
  const underWay = (epic: Issue) => issues.some((one) => one.epic === epic.number && (has(one, LABELS.taken) || has(one, LABELS.inPass) || started.has(one.number)));
  const rank = (epic: Issue) => (started.has(epic.number) ? 0 : (epic.children ?? []).some((n) => !open.has(n)) ? 1 : underWay(epic) ? 2 : 3);
  const epics = issues.filter((one) => has(one, LABELS.epic)).sort(byPriorityThenAge);
  // An epic that waits only for the chef holds nothing while its pull request is mergeable: the kitchen goes on with the next epic (#5888).
  const forChef = (epic: Issue) => has(epic, LABELS.parkedChef) && has(epic, LABELS.approved) && prs.find((pr) => pr.issue === epic.number)?.conflicting !== true;
  // An epic whose open children all wait, through `Depends on`, for an epic that waits only for the chef holds nothing either (#6000).
  const chefEpics = new Set(epics.filter((epic) => unfinished(epic, issues) && forChef(epic)).map((epic) => epic.number));
  const blocked = (n: number, seen: number[] = []): boolean =>
    !seen.includes(n) && (issues.find((one) => one.number === n)?.dependsOn ?? []).some((d) => open.has(d) && (chefEpics.has(d) || blocked(d, [...seen, n])));
  const stuck = (epic: Issue) =>
    !started.has(epic.number) &&
    issues.some((one) => one.epic === epic.number) &&
    issues.every((one) => one.epic !== epic.number || (!has(one, LABELS.taken) && !has(one, LABELS.inPass) && !started.has(one.number) && blocked(one.number)));
  const holding = epics.filter((epic) => unfinished(epic, issues) && !forChef(epic) && !stuck(epic)).sort((a, b) => rank(a) - rank(b));
  return { holding, epics, forChef, open, started };
}
// An epic whose only work left is its final pull request at the pass: no cook works on it, so the next epic of its group may be split, its children waiting for the place.
const atPass = (epic: Issue, issues: readonly Issue[]) => has(epic, LABELS.inPass) && !issues.some((one) => one.epic === epic.number);
// An epic of the group other than `except` that holds its place (not waiting only for the chef, not blocked by it, not only at the pass): while there is one, no lone ticket of the group becomes an epic (split.ts).
export const epicOfGroup = (issues: readonly Issue[], group: number, except: number) => holdingEpics(issues, []).holding.find((one) => one.number !== except && groupOf(one) === group && !atPass(one, issues));
export function epicPlaces(issues: readonly Issue[], prs: readonly PullRequest[]) {
  const { holding, epics, forChef, open, started } = holdingEpics(issues, prs);
  const holder = [0, 1].map((group) => holding.find((epic) => groupOf(epic) === group));
  // The manager splits the group's next epic once no epic of it is cooked, only at the pass at most.
  const splits = [0, 1].map((group) => holding.every((epic) => groupOf(epic) !== group || atPass(epic, issues)));
  const needed = new Set<number>();
  // What a ticket waits for, followed: its own `Depends on`, and every child of an epic it waits for.
  const follow = (n: number): void => {
    if (needed.has(n)) return;
    needed.add(n);
    for (const one of issues) {
      if (one.number === n) one.dependsOn.forEach(follow);
      if (one.epic === n) follow(one.number);
    }
  };
  for (const one of issues) if (holder.some((epic) => epic !== undefined && one.epic === epic.number)) one.dependsOn.forEach(follow);
  const waits = new Map<number, number>();
  for (const one of issues) {
    const epic = epics.find((candidate) => candidate.number === one.epic);
    // A nested epic split earlier is work of its parent: its children never wait for that parent.
    // An epic that waits only for the chef holds nothing: its own children do not wait for it, when no other epic holds the place (#5927).
    if (epic !== undefined && !(forChef(epic) && holder[groupOf(epic)] === undefined) && !holder.includes(epic) && !holder.some((h) => h !== undefined && h.number === epic.epic) && free(one, open) && !started.has(one.number) && !needed.has(one.number)) waits.set(one.number, (holder[groupOf(epic)] ?? epic).number);
  }
  return { holder, waits, splits };
}
