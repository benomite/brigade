// Colors and order through `look-<id>.json` (#5367): a change of a project's colors or of the bar's order is written to the
// gist as that file alone (never `project-<id>.json`, never the station), and another device applies what it reads. A change
// that cannot be written (GitHub cannot be reached, a repository ID cannot be told) waits and is tried again at the next tick.
// Only `#rrggbb` colors and a rank are written: the name of a project never leaves this device.
import { isColor, ROLES, type Colors } from "../colors.ts";
import { serializeLook, type Look } from "./format.ts";
import type { ReadResult, sharedList } from "./gist.ts";

// A project of the bar, in the bar's order. `repository` is its GitHub `<owner>/<name>`, when it has one.
export type OfTheBar = { name: string; repository?: string; colors?: Colors };
export type Applied = { colors: Map<string, Colors>; order: string[] };

type List = Pick<ReturnType<typeof sharedList>, "read" | "writeLook">;

const lookOf = (project: OfTheBar, rank: number): Look | null => {
  const colors = ROLES.map((role) => project.colors?.[role]?.toLowerCase());
  return colors.every((one) => one !== undefined && isColor(one)) ? { colors: colors as string[], rank } : null;
};

// The bar's order once the ranks read from the gist are applied: the projects that have a look take, by rank, the places the
// looked projects hold; the others stay where they are.
export function orderApplied(names: string[], ranks: Map<string, number>): string[] {
  const looked = names.filter((name) => ranks.has(name));
  const sorted = [...looked].sort((a, b) => ranks.get(a)! - ranks.get(b)! || names.indexOf(a) - names.indexOf(b));
  const next = [...names];
  looked.forEach((name, place) => (next[names.indexOf(name)] = sorted[place]!));
  return next;
}

export function lookSync(settings: { list: List; idOf: (repository: string) => Promise<string | null> }) {
  const { list } = settings;
  const ids = new Map<string, string>();
  const known = new Map<string, string>(); // repository ID -> the look the gist holds, as written
  const lastLocal = new Map<string, string>(); // project name -> the look this device last had for it
  const pending = new Map<string, { repository: string; look: Look }>(); // project name -> the look still to write
  // project name -> the look just read from the gist and being applied here: the bar passes through intermediate states on its way
  // there, and those are not the user's changes, so none of them is written back.
  let applying = new Map<string, string>();
  let turn: Promise<unknown> = Promise.resolve(); // change, flush and pull run one after the other

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const done = turn.then(work, work);
    turn = done.catch(() => undefined);
    return done;
  };

  async function idOf(repository: string): Promise<string | null> {
    const held = ids.get(repository);
    if (held !== undefined) return held;
    const id = await settings.idOf(repository).catch(() => null);
    if (id !== null) ids.set(repository, id);
    return id;
  }

  // The bar as it is now: what changed since the last time is queued, then written.
  async function changeNow(bar: OfTheBar[]): Promise<void> {
    const first = lastLocal.size === 0 && pending.size === 0;
    const names = new Set(bar.map((project) => project.name));
    for (const name of [...lastLocal.keys()]) if (!names.has(name)) lastLocal.delete(name);
    for (const name of [...pending.keys()]) if (!names.has(name)) pending.delete(name);
    const looks = bar.map((project, rank) => lookOf(project, rank));
    const arrived = [...applying].every(([name, text]) => {
      const place = bar.findIndex((project) => project.name === name);
      const look = place < 0 ? null : looks[place]!;
      return place < 0 || (look !== null && serializeLook(look) === text);
    });
    const settling = applying.size > 0;
    if (arrived) applying = new Map();
    for (const [rank, project] of bar.entries()) {
      const look = looks[rank]!;
      if (look === null || project.repository === undefined) continue;
      const text = serializeLook(look);
      const before = lastLocal.get(project.name);
      lastLocal.set(project.name, text);
      if (first || before === text || settling) continue;
      const id = ids.get(project.repository);
      if (id !== undefined && known.get(id) === text) pending.delete(project.name);
      else pending.set(project.name, { repository: project.repository, look });
    }
    await flushNow();
  }

  // Writes what waits, one file each; the first failure stops and leaves the rest for the next tick.
  async function flushNow(): Promise<void> {
    for (const [name, { repository, look }] of [...pending]) {
      const id = await idOf(repository);
      if (id === null) return;
      try {
        await list.writeLook(id, look);
      } catch {
        return;
      }
      known.set(id, serializeLook(look));
      if (pending.get(name)?.look === look) pending.delete(name);
    }
  }

  // The gist read again: the colors and order to apply here, and the looks that only this device has are queued.
  async function pullNow(bar: OfTheBar[]): Promise<Applied | null> {
    applying = new Map();
    let result: ReadResult;
    try {
      result = await list.read();
    } catch {
      return null;
    }
    // A throttled or paused reading may be older than what this device wrote: it is not a reading to act on.
    if (result.content === null || (result.status !== "fresh" && result.status !== "unchanged")) return null;
    const projects: Array<{ project: OfTheBar; id: string }> = [];
    for (const project of bar) {
      const id = project.repository === undefined ? null : await idOf(project.repository);
      if (id !== null) projects.push({ project, id });
    }
    const applied: Applied = { colors: new Map(), order: bar.map((project) => project.name) };
    const ranks = new Map<string, number>();
    for (const { project, id } of projects) {
      const look = result.content.looks.get(id);
      if (look === undefined) {
        // The gist has no look for this project: the colors here stay, and the next change or tick writes them.
        const own = lookOf(project, bar.indexOf(project));
        if (own !== null && !pending.has(project.name)) pending.set(project.name, { repository: project.repository!, look: own });
        continue;
      }
      known.set(id, serializeLook(look));
      if (pending.has(project.name) || look.colors.length < ROLES.length) continue;
      applied.colors.set(project.name, Object.fromEntries(ROLES.map((role, place) => [role, look.colors[place]!.toLowerCase()])) as Colors);
      ranks.set(project.name, look.rank);
    }
    applied.order = orderApplied(applied.order, ranks);
    for (const name of ranks.keys()) {
      const place = applied.order.indexOf(name);
      const colors = applied.colors.get(name)!;
      const target = serializeLook({ colors: ROLES.map((role) => colors[role]!), rank: place });
      const own = lookOf(bar.find((project) => project.name === name)!, bar.findIndex((project) => project.name === name));
      if (own === null || serializeLook(own) !== target) applying.set(name, target);
    }
    await flushNow();
    return applied;
  }

  const change = (bar: OfTheBar[]) => inTurn(() => changeNow(bar));
  const flush = () => inTurn(flushNow);
  const pull = (bar: OfTheBar[]) => inTurn(() => pullNow(bar));
  return { change, flush, pull, waiting: () => pending.size };
}
