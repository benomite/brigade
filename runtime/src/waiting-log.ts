// A ready ticket that waits says so in the kitchen's log once, and again only when what it waits for changes:
// the open tickets it depends on, or the epic that holds its group's place (#5020).
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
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
