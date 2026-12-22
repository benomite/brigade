// A ready ticket that waits says so in the kitchen's log once, and again only when what it waits for changes:
// the open tickets it depends on, or the epic that holds its group's place.
import { has, isParked, LABELS, type Action, type Issue, type PullRequest, type Running } from "./kitchen/decide.ts";
import { epicPlaces } from "./epic-places.ts";

export function waitingLog(log: (line: string) => void) {
  let waited = new Map<number, string>();
  return (issues: readonly Issue[], prs: readonly PullRequest[]) => {
    const open = new Set(issues.map((one) => one.number)), { waits } = epicPlaces(issues, prs);
    const now = new Map<number, string>();
    for (const one of issues.filter((issue) => issue.labels.includes(LABELS.ready) && !issue.labels.includes(LABELS.taken))) {
      const on = one.dependsOn.filter((n) => open.has(n)).map((n) => `#${n}`).join(", ");
      if (on !== "") now.set(one.number, on);
      else if (waits.has(one.number)) now.set(one.number, `epic #${waits.get(one.number)}`);
    }
    for (const [n, on] of now) if (waited.get(n) !== on) log(`#${n} is ready but waits for ${on}`);
    waited = now;
  };
}

// Why each ready ticket that is free of any agent is not taken: the idle line of the kitchen and the supervisor's facts say it (#5911, #5919).
export function readyReasons(issues: readonly Issue[], prs: readonly PullRequest[], context: { places: number; running: Running }, taking = 0): Map<number, string> {
  const open = new Set(issues.map((one) => one.number)), { waits } = epicPlaces(issues, prs), publishing = new Set(context.running.publishing ?? []);
  const reasons = new Map<number, string>(), byNumber = new Map(issues.map((one) => [one.number, one]));
  // A dependency that is itself parked says for whom: a wait by design is told apart from an idle by defect (#6041).
  const heldFor = (dep?: Issue) => (dep === undefined ? "" : has(dep, LABELS.parkedChef) ? " (parked for the chef)" : isParked(dep) ? " (parked)" : "");
  for (const one of issues.filter((issue) => has(issue, LABELS.ready) && !has(issue, LABELS.taken) && !has(issue, LABELS.inPass) && !has(issue, LABELS.epic) && !isParked(issue))) {
    const on = one.dependsOn.filter((n) => open.has(n)).map((n) => `#${n}${heldFor(byNumber.get(n))}`).join(", ");
    reasons.set(one.number, !one.trusted ? "its author is not trusted: a writer labels it `accepted` for the kitchen to take it" : has(one, LABELS.human) ? "it carries `human`: it waits for a person" : has(one, LABELS.idea) ? "it carries `idea`: it is not work yet" : publishing.has(one.number) ? "its delivery waits to be published" : on !== "" ? `it depends on ${on}` : waits.has(one.number) ? `it waits for the place of epic #${waits.get(one.number)}`
      : context.places <= 0 ? "the kitchen has no place for a cook (places is 0)"
      : context.places - context.running.cooks.length - taking <= 0 ? `the kitchen's places are full (${context.running.cooks.length} cooks running, ${taking} taken this turn, ${context.places} places)` : "no rule takes it");
  }
  return reasons;
}

// Whether an agent runs, or this turn takes or reviews: the kitchen is not idle.
const working = ({ running: { cooks, passes, manager, supervisor } }: { running: Running }, actions: readonly Action[]) => cooks.length + passes.length > 0 || manager || supervisor || actions.some((action) => action.kind === "take" || action.kind === "review");

// A kitchen with no agent running that takes none of its ready tickets says why, once, and again only when the reason changes (#5911).
export function idleLog(log: (line: string) => void) {
  let said = "";
  return (issues: readonly Issue[], prs: readonly PullRequest[], actions: readonly Action[], context: { places: number; running: Running }) => {
    if (working(context, actions)) return void (said = "");
    const reasons = [...readyReasons(issues, prs, context)].map(([n, why]) => `#${n} (${why})`);
    const line = reasons.length === 0 ? "" : `idle, with ready tickets and no take: ${reasons.join("; ")}`;
    if (line !== said && line !== "") log(line);
    said = line;
  };
}

// What a watch reads of a ticket's comments, and how it writes one.
export type Notes = { comments: (n: number) => Promise<string[]>; comment: (n: number, body: string, marker: string) => Promise<unknown>; log: (line: string) => void };

// A kitchen with no agent running that holds a ready ticket says so on the ticket, once per reason: the hold is never silent there either (#5927).
export function heldNotice({ comments, comment, log }: Notes) {
  const said = new Map<number, string>();
  return async (reasons: ReadonlyMap<number, string>, context: { running: Running }, actions: readonly Action[]) => {
    if (working(context, actions)) return said.clear();
    for (const [n, why] of reasons) {
      if (said.get(n) === why) continue;
      const marker = `<!-- kitchen-held: ${why} -->`;
      try {
        if (!(await comments(n)).some((body) => body.includes(marker))) await comment(n, `The kitchen holds this ticket, no cook takes it: ${why}.`, `\n\n${marker}`);
        said.set(n, why);
      } catch (error) { log(`#${n} held, the reason could not be written on it — ${(error as Error).message}`); }
    }
    for (const n of [...said.keys()]) if (!reasons.has(n)) said.delete(n);
  };
}
