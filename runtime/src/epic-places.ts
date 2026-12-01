// The places of epics (#5020), read by decide.ts and the kitchen's log of waiting tickets. Pure, with no I/O, like decide.ts.
import { byPriorityThenAge, free, has, isParked, LABELS, priority, type Issue, type PullRequest } from "./kitchen/decide.ts";

// One epic at a time, plus one prio:0 epic (#5020). In each group, the place goes to an epic with an open child that moves
// (taken, in pass, or free): first one with a child closed (`children`: it may be between two children), then one with a
// child under way (taken, in pass, or with a pull request), then by priority and age. A parked epic, or one whose children
// all wait, holds none, except an approved epic waiting for the chef's merge (`parked:chef` and `approved`): the child that
// fixes its conflict would otherwise wait for it (#5082). A free child of another open epic waits for the place (`waits`:
// the epic it waits for), unless its pull request is open: started work finishes.
export const groupOf = (issue: Issue) => (priority(issue) === 0 ? 0 : 1);
export function epicPlaces(issues: readonly Issue[], prs: readonly PullRequest[]) {
  const open = new Set(issues.map((one) => one.number)), started = new Set(prs.map((pr) => pr.issue));
  const moving = (epic: Issue) => issues.filter((one) => one.epic === epic.number && (has(one, LABELS.taken) || has(one, LABELS.inPass) || free(one, open)));
  const underWay = (epic: Issue) => ((epic.children ?? []).some((n) => !open.has(n)) ? 0 : moving(epic).some((one) => !free(one, open) || started.has(one.number)) ? 1 : 2);
  const epics = issues.filter((one) => has(one, LABELS.epic)).sort(byPriorityThenAge);
  const awaitingMerge = (epic: Issue) => has(epic, LABELS.parkedChef) && has(epic, LABELS.approved);
  const holding = epics.filter((epic) => epic.trusted && (!isParked(epic) || awaitingMerge(epic)) && !has(epic, LABELS.human) && !has(epic, LABELS.idea) && moving(epic).length > 0).sort((a, b) => underWay(a) - underWay(b));
  const holder = [0, 1].map((group) => holding.find((epic) => groupOf(epic) === group));
  const waits = new Map<number, number>();
  for (const one of issues) {
    const epic = epics.find((candidate) => candidate.number === one.epic);
    if (epic !== undefined && !holder.includes(epic) && free(one, open) && !started.has(one.number)) waits.set(one.number, (holder[groupOf(epic)] ?? epic).number);
  }
  return { holder, waits };
}
