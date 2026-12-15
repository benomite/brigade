// The manager's split. A lone ticket, or an epic with no parent, becomes an epic with its own branch `epic/<n>`.
// A ticket that is already an epic's child (`Epic: #N`) never becomes a second level of epic: its tickets are opened
// as children of #N (cooked and merged on `epic/N`), every open ticket that waited for it waits for all of them, in its body
// and in GitHub's "blocked by" links, then it closes as not planned. It closes last, so nothing that waits for it starts
// early and its epic always has an open child. A split that stops in the middle throws `SplitStopped`: the kitchen keeps
// the manager's run and replays its answer at its next turn, without asking the manager again. What is already done is
// found again on GitHub and never done twice: every child ends on `Split from #<n>.`, so a child GitHub created but
// answered with an error is found like the others. The parent's label and comment, or the replaced ticket's rewiring and
// closing, come only once all the children exist.
import { epicOfGroup, groupOf } from "./epic-places.ts";
import { epicBranch, siblingDependencies } from "./epics.ts";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import { dependsOn } from "./shared/dependencies.ts";
import type { Gestures } from "./kitchen/github.ts";

// `issues`: the open tickets of this turn; a lone ticket split becomes an epic there too, for the rest of the answer.
export type SplitContext = { act: Gestures; base: string; says: string; issues: Map<number, Issue> };

// A split that could not be finished: nothing is lost, the kitchen replays it.
export class SplitStopped extends Error {
  issue: number;
  constructor(message: string, issue: number) { super(message); this.issue = issue; }
}

// The children a stopped split already opened: the latest issues of a trusted author whose body ends on `Split from #<n>.`, in order.
async function opened(act: Gestures, n: number): Promise<number[]> {
  const from = new RegExp(`^Split from #${n}\\.$`, "m");
  return (await act.latest()).filter((one) => one.trusted).filter((one) => from.test(one.body)).map((one) => one.number).sort((a, b) => a - b);
}

// Opens the split's tickets and returns their numbers, in the manager's order.
export const split = (context: SplitContext, issue: Issue, tickets: ReadonlyArray<{ title: string; body: string }>): Promise<number[]> =>
  finish(context, issue, tickets).catch((error: Error) => { throw new SplitStopped(error.message, issue.number); });

async function finish(context: SplitContext, issue: Issue, tickets: ReadonlyArray<{ title: string; body: string }>): Promise<number[]> {
  const { act, says } = context;
  // A child is work the manager put on the rail: it is fired, at its parent's priority.
  const labels = [LABELS.ready, ...issue.labels.filter((label) => /^prio:\d+$/.test(label))];
  if (issue.split === true && issue.epic === undefined) {
    // A split epic gets more children, on its own branch; it stays open and keeps its label.
    // Only the new children: the ones it already had (also `Split from #<n>.`) are never named as added, and a replayed
    // split finds again, by title, the ones it already opened.
    const from = new RegExp(`^Split from #${issue.number}\\.$`, "m");
    const existing = (await act.latest()).filter((one) => one.trusted && from.test(one.body));
    const all: number[] = [];
    for (const ticket of tickets) {
      const found = existing.find((one) => one.title === ticket.title && !all.includes(one.number));
      all.push(found?.number ?? await act.open(ticket.title, `${siblingDependencies(ticket.body, all)}\n\nEpic: #${issue.number}\nSplit from #${issue.number}.`, labels));
    }
    const said = `${says}added ${all.map((n) => `#${n}`).join(", ")} as children of this epic.`;
    if (!(await act.comments(issue.number)).some((one) => one.body.trim() === said)) await act.comment(issue.number, said);
    context.issues.set(issue.number, { ...issue, children: [...(issue.children ?? []), ...all] });
    return all;
  }
  if (issue.epic === undefined) {
    const children = await opened(act, issue.number);
    // One epic at a time per group: while another epic of its group is unfinished, a lone ticket whose split has not
    // started waits, labelled `epic` and not split; the manager is called on it once the place is free.
    const other = children.length === 0 ? epicOfGroup([...context.issues.values()], groupOf(issue), issue.number) : undefined;
    if (other !== undefined) {
      await act.labels(issue.number, [LABELS.epic], [LABELS.ready]);
      await act.comment(issue.number, `${says}this ticket must be split, but epic #${other.number} of its group is not finished: it waits as an epic, and is split once that epic is closed or parked.`);
      return [];
    }
    // The epic's branch comes before its children: they are cooked on it.
    await act.createBranch(epicBranch(issue.number), context.base);
    for (const ticket of tickets.slice(children.length)) children.push(await act.open(ticket.title, `${siblingDependencies(ticket.body, children)}\n\nEpic: #${issue.number}\nSplit from #${issue.number}.`, labels));
    await act.labels(issue.number, [LABELS.epic], [LABELS.ready]);
    const said = `${says}split into ${children.map((n) => `#${n}`).join(", ")}.`;
    if (!(await act.comments(issue.number)).some((one) => one.body.trim() === said)) await act.comment(issue.number, said);
    // The rest of the same answer sees it as an epic of its group: a second lone ticket of the group waits for it.
    context.issues.set(issue.number, { ...issue, labels: [...issue.labels.filter((label) => label !== LABELS.ready), LABELS.epic], split: true, children });
    return children;
  }
  const n = issue.number, all = await opened(act, n);
  for (const ticket of tickets.slice(all.length)) all.push(await act.open(ticket.title, `${siblingDependencies(ticket.body, all)}\n\nEpic: #${issue.epic}\nSplit from #${n}.`, labels));
  const replacements = all.map((one) => `#${one}`).join(", ");
  for (const waiting of [...context.issues.values()].filter((one) => one.dependsOn.includes(n) && one.number !== n && !all.includes(one.number))) {
    const declared = dependsOn(await act.body(waiting.number));
    if (declared.includes(n) && all.some((one) => !declared.includes(one))) await act.appendToBody(waiting.number, `Depends on ${replacements}: they replace #${n}.`);
    const links = await act.blockers(waiting.number);
    if (!links.includes(n)) continue;
    for (const one of all.filter((r) => !links.includes(r))) await act.block(waiting.number, one);
  }
  // Its replacements are named before it closes: a kitchen stopped between its closing and the closing's comment still leaves them said.
  const said = `${says}split into ${replacements}, children of #${issue.epic}: they replace this ticket, which closes.`;
  if (!(await act.comments(n)).some((one) => one.body.trim() === said)) await act.comment(n, said);
  // Not planned: the epic's progress never counts a replaced ticket as work done.
  await act.close(n, `${says}Closed: replaced by ${replacements}.`, "not planned");
  return all;
}
