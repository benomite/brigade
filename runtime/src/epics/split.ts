import { epicInTheWay, zonesOf } from "./epic-places.ts";
import { epicBranch, siblingDependencies } from "./epics.ts";
import type { Issue, Gestures } from "../kitchen/index.ts";
import { dependsOn, LABELS } from "../shared/index.ts";

type Ticket = { title: string; body: string };
type Answer = { tickets: readonly Ticket[]; zones?: unknown };
export type SplitContext = { act: Gestures; base: string; says: string; issues: Map<number, Issue> };

export class SplitStopped extends Error {
  issue: number;
  constructor(message: string, issue: number) { super(message); this.issue = issue; }
}

const sayOnce = async (act: Gestures, n: number, said: string) => {
  if (!(await act.comments(n)).some((one) => one.body.trim() === said)) await act.comment(n, said);
};
async function opened(act: Gestures, n: number): Promise<number[]> {
  const from = new RegExp(`^Split from #${n}\\.$`, "m");
  return (await act.latest()).filter((one) => one.trusted).filter((one) => from.test(one.body)).map((one) => one.number).sort((a, b) => a - b);
}

export const split = (context: SplitContext, issue: Issue, answer: Answer): Promise<number[]> =>
  finish(context, issue, answer).catch((error: Error) => { throw new SplitStopped(error.message, issue.number); });

async function finish(context: SplitContext, issue: Issue, { tickets, zones: declared }: Answer): Promise<number[]> {
  const { act, says } = context;
  const labels = [LABELS.ready, ...issue.labels.filter((label) => /^prio:\d+$/.test(label))];
  const openChild = async (ticket: Ticket, siblings: number[], epic: number) =>
    siblings.push(await act.open(ticket.title, `${siblingDependencies(ticket.body, siblings)}\n\nEpic: #${epic}\nSplit from #${issue.number}.`, labels));
  if (issue.split === true && issue.epic === undefined) {
    const from = new RegExp(`^Split from #${issue.number}\\.$`, "m");
    const existing = (await act.latest()).filter((one) => one.trusted && from.test(one.body));
    const all: number[] = [];
    for (const ticket of tickets) {
      const found = existing.find((one) => one.title === ticket.title && !all.includes(one.number));
      if (found) all.push(found.number);
      else await openChild(ticket, all, issue.number);
    }
    const said = `${says}added ${all.map((n) => `#${n}`).join(", ")} as children of this epic.`;
    await sayOnce(act, issue.number, said);
    context.issues.set(issue.number, { ...issue, children: [...(issue.children ?? []), ...all] });
    return all;
  }
  if (issue.epic === undefined) {
    const children = await opened(act, issue.number);
    const zones = issue.zones ?? zonesOf(`Zones: ${declared ?? ""}`);
    const other = children.length === 0 ? epicInTheWay([...context.issues.values()], { ...issue, zones }) : undefined;
    if (!issue.zones && (zones ?? other)) await act.appendToBody(issue.number, `Zones: ${zones ?? "."}`);
    if (other !== undefined) {
      await act.labels(issue.number, [LABELS.epic], [LABELS.ready]);
      await act.comment(issue.number, `${says}this ticket must be split, but epic #${other.number} of its group is not finished: it waits as an epic, and is split once that epic is closed or parked.`);
      return [];
    }
    await act.createBranch(epicBranch(issue.number), context.base);
    for (const ticket of tickets.slice(children.length)) await openChild(ticket, children, issue.number);
    await act.labels(issue.number, [LABELS.epic], [LABELS.ready]);
    const said = `${says}split into ${children.map((n) => `#${n}`).join(", ")}.`;
    await sayOnce(act, issue.number, said);
    context.issues.set(issue.number, { ...issue, labels: [...issue.labels.filter((label) => label !== LABELS.ready), LABELS.epic], split: true, children, zones });
    return children;
  }
  const n = issue.number, all = await opened(act, n);
  for (const ticket of tickets.slice(all.length)) await openChild(ticket, all, issue.epic);
  const replacements = all.map((one) => `#${one}`).join(", ");
  for (const waiting of [...context.issues.values()].filter((one) => one.dependsOn.includes(n) && one.number !== n && !all.includes(one.number))) {
    const declared = dependsOn(await act.body(waiting.number));
    if (declared.includes(n) && all.some((one) => !declared.includes(one))) await act.appendToBody(waiting.number, `Depends on ${replacements}: they replace #${n}.`);
    const links = await act.blockers(waiting.number);
    if (!links.includes(n)) continue;
    for (const one of all.filter((r) => !links.includes(r))) await act.block(waiting.number, one);
  }
  const said = `${says}split into ${replacements}, children of #${issue.epic}: they replace this ticket, which closes.`;
  await sayOnce(act, n, said);
  await act.close(n, `${says}Closed: replaced by ${replacements}.`, "not planned");
  return all;
}
