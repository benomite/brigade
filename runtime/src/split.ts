// The manager's split (#4967). A lone ticket, or an epic with no parent, becomes an epic with its own branch `epic/<n>`, as
// before. A ticket that is already an epic's child (`Epic: #N`) never becomes a second level of epic: its tickets are opened
// as children of #N (cooked and merged on `epic/N`), every open ticket that waited for it waits for all of them, in its body
// and in GitHub's "blocked by" links, then it closes as not planned. It closes last, so nothing that waits for it starts
// early and its epic always has an open child. A split that stops in the middle (#5136) throws `SplitStopped`: the kitchen keeps
// the manager's run and replays its answer at its next turn, restarted or not, without asking the manager again. What is already
// done is found again on GitHub and never done twice: every child ends on `Split from #<n>.`, so a child GitHub created but
// answered with an error is found like the others. The parent's label and comment, or the replaced ticket's rewiring and closing,
// come only once all the children exist.
import { epicOfGroup, groupOf } from "./epic-places.ts";
import { epicBranch, siblingDependencies } from "./epics.ts";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import { dependsOn } from "./kitchen/dependencies.ts";
import { TRUSTED, trustedComments, type Gestures, type Gh } from "./kitchen/github.ts";

// `issues`: the open tickets of this turn; a lone ticket split becomes an epic there too, for the rest of the answer.
export type SplitContext = { act: Gestures; gh?: Gh; repo?: string; base: string; says: string; issues: Map<number, Issue> };

// The latest issues (not pull requests) of a trusted author.
async function recentIssues(gh: Gh, repo: string): Promise<Array<{ number: number; body: string | null }>> {
  const recent = JSON.parse(await gh(["api", `repos/${repo}/issues?state=all&sort=created&direction=desc&per_page=100`])) as Array<{ number: number; body: string | null; author_association: string; pull_request?: unknown }>;
  return recent.filter((one) => one.pull_request === undefined && TRUSTED.has(one.author_association));
}

// A split that could not be finished: nothing is lost, the kitchen replays it.
export class SplitStopped extends Error {
  issue: number;
  constructor(message: string, issue: number) { super(message); this.issue = issue; }
}

// The children a stopped split already opened: the latest issues of a trusted author whose body ends on `Split from #<n>.`, in order.
async function opened(gh: Gh, repo: string, n: number): Promise<number[]> {
  const from = new RegExp(`^Split from #${n}\\.$`, "m");
  return (await recentIssues(gh, repo)).filter((one) => from.test(one.body ?? "")).map((one) => one.number).sort((a, b) => a - b);
}

// Opens the split's tickets and returns their numbers, in the manager's order.
export const split = (context: SplitContext, issue: Issue, tickets: ReadonlyArray<{ title: string; body: string }>): Promise<number[]> =>
  finish(context, issue, tickets).catch((error: Error) => { throw new SplitStopped(error.message, issue.number); });

async function finish(context: SplitContext, issue: Issue, tickets: ReadonlyArray<{ title: string; body: string }>): Promise<number[]> {
  const { act, says } = context;
  // A child is work the manager put on the rail: it is fired, at its parent's priority.
  const labels = [LABELS.ready, ...issue.labels.filter((label) => /^prio:\d+$/.test(label))];
  if (issue.epic === undefined) {
    const { gh, repo } = context;
    const children = gh === undefined || repo === undefined ? [] : await opened(gh, repo, issue.number);
    // One epic at a time per group (#5167): while another epic of its group is unfinished, a lone ticket whose split has not
    // started (no child yet) waits, labelled `epic` and not split; the manager is called on it once the place is free.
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
    if (gh === undefined || repo === undefined || !(await trustedComments(gh, repo, issue.number)).some((one) => one.body.trim() === said)) await act.comment(issue.number, said);
    // The rest of the same answer sees it as an epic of its group: a second lone ticket of the group waits for it.
    context.issues.set(issue.number, { ...issue, labels: [...issue.labels.filter((label) => label !== LABELS.ready), LABELS.epic], split: true, children });
    return children;
  }
  const { gh, repo } = context;
  if (gh === undefined || repo === undefined) throw new Error("a child's split needs GitHub");
  const api = async <T>(path: string): Promise<T> => JSON.parse(await gh(["api", `repos/${repo}/${path}`])) as T;
  const n = issue.number;
  const all = await opened(gh, repo, n);
  for (const ticket of tickets.slice(all.length)) all.push(await act.open(ticket.title, `${siblingDependencies(ticket.body, all)}\n\nEpic: #${issue.epic}\nSplit from #${n}.`, labels));
  const replacements = all.map((one) => `#${one}`).join(", ");
  for (const waiting of [...context.issues.values()].filter((one) => one.dependsOn.includes(n) && one.number !== n && !all.includes(one.number))) {
    const declared = dependsOn((await api<{ body: string | null }>(`issues/${waiting.number}`)).body ?? "");
    if (declared.includes(n) && all.some((one) => !declared.includes(one))) await act.appendToBody(waiting.number, `Depends on ${replacements}: they replace #${n}.`);
    const links = (await api<Array<{ number: number }>>(`issues/${waiting.number}/dependencies/blocked_by?per_page=100`)).map((one) => one.number);
    if (!links.includes(n)) continue;
    for (const one of all.filter((r) => !links.includes(r))) await gh(["api", "-X", "POST", `repos/${repo}/issues/${waiting.number}/dependencies/blocked_by`, "-F", `issue_id=${(await api<{ id: number }>(`issues/${one}`)).id}`]);
  }
  // Its replacements are named before it closes: a kitchen stopped between its closing and the closing's comment still leaves them said.
  const said = `${says}split into ${replacements}, children of #${issue.epic}: they replace this ticket, which closes.`;
  if (!(await trustedComments(gh, repo, n)).some((one) => one.body.trim() === said)) await act.comment(n, said);
  // Not planned: the epic's progress never counts a replaced ticket as work done.
  await act.close(n, `${says}Closed: replaced by ${replacements}.`, "not planned");
  return all;
}
