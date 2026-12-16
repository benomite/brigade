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

// A kitchen with no agent running that takes none of its ready tickets says why, once, and again only when the reason changes (#5911).
export function idleLog(log: (line: string) => void) {
  let said = "";
  return (issues: readonly Issue[], prs: readonly PullRequest[], actions: readonly Action[], context: { places: number; running: Running }) => {
    const { cooks, passes, manager, supervisor } = context.running;
    if (cooks.length + passes.length > 0 || manager || supervisor || actions.some((action) => action.kind === "take" || action.kind === "review")) return void (said = "");
    const open = new Set(issues.map((one) => one.number)), { waits } = epicPlaces(issues, prs), publishing = new Set(context.running.publishing ?? []);
    const reasons = issues.filter((one) => has(one, LABELS.ready) && !has(one, LABELS.taken) && !has(one, LABELS.inPass) && one.trusted && !isParked(one) && !has(one, LABELS.epic) && !has(one, LABELS.human) && !has(one, LABELS.idea)).map((one) => {
      const why = publishing.has(one.number) ? "its delivery waits to be published" : one.dependsOn.some((n) => open.has(n)) ? `it depends on ${one.dependsOn.filter((n) => open.has(n)).map((n) => `#${n}`).join(", ")}`
        : waits.has(one.number) ? `it waits for the place of epic #${waits.get(one.number)}` : context.places <= 0 ? "the kitchen has no place for a cook (places is 0)" : "no rule takes it";
      return `#${one.number} (${why})`;
    });
    const line = reasons.length === 0 ? "" : `idle, with ready tickets and no take: ${reasons.join("; ")}`;
    if (line !== said && line !== "") log(line);
    said = line;
  };
}
