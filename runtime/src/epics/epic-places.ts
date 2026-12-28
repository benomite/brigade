import { LABELS } from "../shared/index.ts";
import { byPriorityThenAge, free, has, isParked, priority, type Issue, type PullRequest } from "../kitchen/index.ts";

export const zonesOf = (body: string) => /^Zones:[ \t]*(.+)$/im.exec(body)?.[1]?.match(/[^,\s`]+/g)?.map((one) => one.replace(/^\.\/|^\/+|\/+$/g, "") || ".");
const inside = (x: string, y: string) => y === "." || `${x}/`.startsWith(`${y}/`);
const crosses = (a: Issue, b: Issue) => (priority(a) === 0) === (priority(b) === 0) && (!a.zones || !b.zones || a.zones.some((x) => b.zones?.some((y) => inside(x, y) || inside(y, x))));
const waitsForAHuman = (ticket: Issue) => has(ticket, LABELS.parkedChef) || has(ticket, LABELS.human);
const unfinished = (epic: Issue, issues: readonly Issue[]) =>
  epic.trusted && has(epic, LABELS.epic) && (!isParked(epic) || (has(epic, LABELS.parkedChef) && has(epic, LABELS.approved))) && !has(epic, LABELS.human) && !has(epic, LABELS.idea) && (epic.split === true || issues.some((one) => one.epic === epic.number));
function holdingEpics(issues: readonly Issue[], prs: readonly PullRequest[]) {
  const open = new Set(issues.map((one) => one.number)), started = new Set(prs.map((pr) => pr.issue));
  const moving = (one: Issue) => has(one, LABELS.taken) || has(one, LABELS.inPass) || started.has(one.number);
  const underWay = (epic: Issue) => issues.some((one) => one.epic === epic.number && moving(one));
  const rank = (epic: Issue) => (started.has(epic.number) ? 0 : (epic.children ?? []).some((n) => !open.has(n)) ? 1 : underWay(epic) ? 2 : 3);
  const epics = issues.filter((one) => has(one, LABELS.epic)).sort(byPriorityThenAge);
  const forChef = (epic: Issue) => has(epic, LABELS.parkedChef) && has(epic, LABELS.approved) && prs.find((pr) => pr.issue === epic.number)?.conflicting !== true;
  const chefEpics = new Set(epics.filter((epic) => unfinished(epic, issues) && forChef(epic)).map((epic) => epic.number));
  const waitsForTheChef = (n: number) => chefEpics.has(n) || issues.some((one) => one.number === n && waitsForAHuman(one));
  const blocked = (n: number, seen: number[] = []): boolean =>
    !seen.includes(n) && (issues.find((one) => one.number === n)?.dependsOn ?? []).some((d) => open.has(d) && (waitsForTheChef(d) || blocked(d, [...seen, n])));
  const stuck = (epic: Issue) =>
    !started.has(epic.number) &&
    issues.some((one) => one.epic === epic.number) &&
    issues.every((one) => one.epic !== epic.number || waitsForAHuman(one) || (!moving(one) && blocked(one.number)));
  const holding = epics.filter((epic) => unfinished(epic, issues) && !forChef(epic) && !stuck(epic)).sort((a, b) => rank(a) - rank(b));
  return { holding, epics, forChef, open, started };
}
export const epicInTheWay = (issues: readonly Issue[], epic: Issue) =>
  holdingEpics(issues, []).holding.find((one) => crosses(one, epic) && (!has(one, LABELS.inPass) || issues.some((child) => child.epic === one.number)));
export function epicPlaces(issues: readonly Issue[], prs: readonly PullRequest[]) {
  const { holding, epics, forChef, open, started } = holdingEpics(issues, prs);
  const holders: Issue[] = [];
  for (const epic of holding) if (!holders.some((one) => crosses(one, epic))) holders.push(epic);
  const needed = new Set<number>();
  const follow = (n: number): void => {
    if (needed.has(n)) return;
    needed.add(n);
    for (const one of issues) {
      if (one.number === n) one.dependsOn.forEach(follow);
      if (one.epic === n) follow(one.number);
    }
  };
  for (const one of issues) if (holders.some((epic) => one.epic === epic.number)) one.dependsOn.forEach(follow);
  const waits = new Map<number, number>();
  for (const one of issues) {
    const epic = epics.find((candidate) => candidate.number === one.epic);
    const holder = epic && holders.find((h) => crosses(h, epic));
    if (epic !== undefined && !(forChef(epic) && !holder) && !holders.includes(epic) && !holders.some((h) => h.number === epic.epic) && free(one, open) && !started.has(one.number) && !needed.has(one.number)) waits.set(one.number, (holder ?? epic).number);
  }
  return { holders, waits };
}
