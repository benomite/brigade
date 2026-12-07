// Colors and order through `look-<id>.json` (#5367): a change of colors or of the bar's order is written as that file alone (never
// `project-<id>.json`, never the station), another device applies what it reads; a change that cannot be written waits for the next tick.
// Only `#rrggbb` colors and a rank are written: the name of a project never leaves this device.
import { isColor, ROLES, type Colors } from "../colors.ts";
import { serializeLook, type Look } from "./format.ts";
import type { ReadResult, sharedList } from "./gist.ts";

// A project of the bar, in the bar's order; `repository` is its GitHub `<owner>/<name>`, when it has one.
export type OfTheBar = { name: string; repository?: string; colors?: Colors };
export type Applied = { colors: Map<string, Colors>; order: string[] };

type List = Pick<ReturnType<typeof sharedList>, "read" | "writeLookIfGist">;

const lookOf = (project: OfTheBar, rank: number): Look | null => {
  const colors = ROLES.map((role) => project.colors?.[role]?.toLowerCase());
  return colors.every((one) => one !== undefined && isColor(one)) ? { colors: colors as string[], rank } : null;
};

// The bar's order once the ranks read are applied: the looked projects take, by rank, the places they hold; the others stay put.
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
  const lastLocal = new Map<string, string>(); // project name -> the look this device last had for it
  const pending = new Map<string, { repository: string; look: Look }>(); // project name -> the look still to write
  // project name -> the look just read and being applied here: the intermediate states of the bar on its way there are not written back.
  let applying = new Map<string, string>();
  let turn: Promise<unknown> = Promise.resolve(); // change, flush and pull run one after the other
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const done = turn.then(work, work);
    turn = done.catch(() => undefined);
    return done;
  };
  const idOf = async (repository: string): Promise<string | null> => {
    const id = ids.get(repository) ?? (await settings.idOf(repository).catch(() => null));
    if (id !== null) ids.set(repository, id);
    return id;
  };
  const place = (bar: OfTheBar[], name: string) => bar.findIndex((project) => project.name === name);

  // The bar as it is now: what changed since the last time is queued, then written.
  async function changeNow(bar: OfTheBar[]): Promise<void> {
    const first = lastLocal.size === 0 && pending.size === 0;
    for (const map of [lastLocal, pending]) for (const name of [...map.keys()]) if (place(bar, name) < 0) map.delete(name);
    const looks = bar.map((project, rank) => lookOf(project, rank));
    const settling = applying.size > 0;
    if ([...applying].every(([name, text]) => place(bar, name) < 0 || (looks[place(bar, name)] !== null && serializeLook(looks[place(bar, name)]!) === text))) applying = new Map();
    for (const [rank, project] of bar.entries()) {
      const look = looks[rank];
      if (!look || project.repository === undefined) continue;
      const text = serializeLook(look);
      const before = lastLocal.get(project.name);
      lastLocal.set(project.name, text);
      if (first || before === text || settling) continue;
      pending.set(project.name, { repository: project.repository, look });
    }
    await flushNow();
  }

  // Writes what waits, one file each; the first failure stops and leaves the rest for the next tick.
  async function flushNow(): Promise<void> {
    for (const [name, { repository, look }] of [...pending]) {
      const id = await idOf(repository);
      // No gist yet (the migration has not created it) or GitHub cannot be reached: the look waits.
      if (id === null || !(await list.writeLookIfGist(id, look).catch(() => false))) return;
      if (pending.get(name)?.look === look) pending.delete(name);
    }
  }

  // The gist read again: the colors and order to apply here; the looks that only this device has are queued.
  async function pullNow(bar: OfTheBar[]): Promise<Applied | null> {
    applying = new Map();
    // The bar as it is before anything is applied is the reference: the user's first change after this reading is a change to write.
    for (const [rank, project] of bar.entries()) {
      const own = lookOf(project, rank);
      if (own !== null && !lastLocal.has(project.name)) lastLocal.set(project.name, serializeLook(own));
    }
    const result: ReadResult | null = await list.read().catch(() => null);
    // The list is shared with the project list, which reads too: a throttled or paused reading is the last one read (a write drops it), so it is applied.
    if (result?.content == null || result.status === "no-gist") return null;
    const applied: Applied = { colors: new Map(), order: bar.map((project) => project.name) };
    const ranks = new Map<string, number>();
    for (const [at, project] of bar.entries()) {
      const id = project.repository === undefined ? null : await idOf(project.repository);
      if (id === null) continue;
      const look = result.content.looks.get(id);
      const own = lookOf(project, at);
      if (look === undefined) {
        // No look in the gist for this project: the colors here stay, and the next change or tick writes them.
        if (own !== null && !pending.has(project.name)) pending.set(project.name, { repository: project.repository!, look: own });
        continue;
      }
      if (pending.has(project.name) || look.colors.length < ROLES.length) continue;
      applied.colors.set(project.name, Object.fromEntries(ROLES.map((role, n) => [role, look.colors[n]!.toLowerCase()])) as Colors);
      ranks.set(project.name, look.rank);
    }
    applied.order = orderApplied(applied.order, ranks);
    for (const name of ranks.keys()) {
      const colors = applied.colors.get(name)!;
      const target = serializeLook({ colors: ROLES.map((role) => colors[role]!), rank: applied.order.indexOf(name) });
      const own = lookOf(bar[place(bar, name)]!, place(bar, name));
      if (own === null || serializeLook(own) !== target) applying.set(name, target);
    }
    await flushNow();
    return applied;
  }

  return { change: (bar: OfTheBar[]) => inTurn(() => changeNow(bar)), flush: () => inTurn(flushNow), pull: (bar: OfTheBar[]) => inTurn(() => pullNow(bar)), waiting: () => pending.size };
}
