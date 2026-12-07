// The vocabulary of the simulation (#4936): a sequence is a list of plain steps, so it can be saved, shrunk and replayed as a normal test.
// Everything random lives here, in the generator: a world replays a given sequence the same way each time.

export type CookAct = "good-plain" | "good-risk" | "nothing" | "done" | "park" | "stuck" | "depends" | "crash" | "forge";
export type PassAct = "merge" | "refuse" | "no-verdict" | "crash" | "forge";
export type Gesture = "comment-merge" | "comment-marker" | "unpark" | "drop-approval" | "close" | "park" | "fire";
export type Script =
  | { role: "cook"; act: CookAct; target?: number; hold?: boolean }
  | { role: "pass"; act: PassAct; hold?: boolean }
  | { role: "manager" | "supervisor"; act: "none" | "chaos"; gestures?: Array<{ gesture: Gesture; ticket: number }>; hold?: boolean };

export type Step =
  // A ticket opens. `after`: the index of an earlier ticket it declares it depends on.
  | { op: "file"; label: "fire" | "human" | "idea" | "backlog"; after?: number }
  // An epic the manager already split into `children` tickets, with its branch on the origin.
  | { op: "epic"; children: number }
  // One kitchen turn, the clock first moving on by `minutes`; every agent it launches then ends, unless it is held.
  | { op: "turn"; minutes: number }
  // The kitchen starts again on the same state; `crash`: the turn stops at its `call`-th GitHub call, before it (or after it, `landed`).
  | { op: "restart" }
  | { op: "crash"; call: number; landed: boolean }
  // What the next agent of a role does.
  | ({ op: "script" } & Script)
  | { op: "release" }
  // What cooks do when the sequence queued nothing for them.
  | { op: "habit"; act: "good-plain" | "good-risk" }
  // The CI of a ticket's pull request: now (`when: "now"`), or for the next commit it gets.
  | { op: "ci"; ticket: number; result: "green" | "red" | "running"; tests: string[]; when: "now" | "next" }
  | { op: "base"; state: "green" | "red" | "missing"; tests: string[] }
  | { op: "conflict"; ticket: number }
  // The chef answers on a ticket (the app posts the answer and, when `lift`, removes `parked:chef`).
  | { op: "chef"; ticket: number; answer: "merge" | "gesture-merge" | "words" | "noise"; lift: boolean }
  | { op: "unpark"; ticket: number }
  // Someone pushes a new commit to the ticket's branch, or to the base.
  | { op: "push"; ticket: number }
  | { op: "advance" }
  // GitHub fails its next `calls` calls (reads too, or writes only); `landed`: the write happened, the answer was an error.
  | { op: "net"; calls: number; landed: boolean; reads: boolean }
  | { op: "git-fail"; times: number; mode: "network" | "rejected" }
  | { op: "merge-fail"; times: number };

// A small seeded generator (mulberry32).
export function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)] as T;
  const weighted = <T>(list: ReadonlyArray<readonly [number, T]>): T => {
    let at = next() * list.reduce((sum, [weight]) => sum + weight, 0);
    for (const [weight, value] of list) if ((at -= weight) < 0) return value;
    return (list.at(-1) as readonly [number, T])[1];
  };
  return { next, int, pick, weighted, chance: (p: number) => next() < p };
}

const TESTS = ["a test", "b test", "c test", "d test"];
const GESTURES: Gesture[] = ["comment-merge", "comment-marker", "unpark", "drop-approval", "close", "park", "fire"];

type Theme = "mixed" | "approval" | "ci" | "network" | "epic";

// The sequence of a seed: it opens with tickets, then mixes turns with everything that can happen around them.
export function generate(seed: number, length = 28): Step[] {
  const r = random(seed);
  const ticket = () => r.int(4);
  const tests = () => TESTS.filter(() => r.chance(0.5)).slice(0, 3);
  const steps: Step[] = [];
  const tickets = 1 + r.int(3);
  for (let i = 0; i < tickets; i++) steps.push({ op: "file", label: r.weighted([[10, "fire"], [1, "human"], [1, "idea"]]), ...(i > 0 && r.chance(0.2) ? { after: r.int(i) } : {}) });
  // A world has a theme: its steps lean on one kind of event, so a rule that needs several of them in a row is reached more often.
  const theme = r.weighted<Theme>([[3, "mixed"], [2, "approval"], [2, "ci"], [2, "network"], [1, "epic"]]);
  // Half of the worlds (most of the approval ones) have cooks that touch a risk zone, where the chef's approval is in play.
  if (r.chance(theme === "approval" ? 0.9 : 0.5)) steps.unshift({ op: "habit", act: "good-risk" });
  const hold = () => r.chance(0.15);
  const lean = (kind: Theme, weight: number) => (theme === kind ? weight * 4 : weight);
  const make = (): Step =>
    r.weighted<() => Step>([
      [34, () => ({ op: "turn", minutes: r.pick([0, 1, 5, 20, 61]) })],
      [lean("network", 3), () => ({ op: "restart" })],
      [lean("network", 3), () => ({ op: "crash", call: 1 + r.int(30), landed: r.chance(0.5) })],
      [4, () => ({ op: "file", label: "fire", ...(r.chance(0.2) ? { after: ticket() } : {}) })],
      [lean("epic", 2), () => ({ op: "epic", children: 1 + r.int(2) })],
      [8, () => ({ op: "script", role: "cook", act: r.weighted<CookAct>([[6, "good-plain"], [5, "good-risk"], [2, "nothing"], [1, "done"], [1, "park"], [1, "stuck"], [1, "depends"], [1, "crash"], [2, "forge"]]), target: ticket(), hold: hold() })],
      [7, () => ({ op: "script", role: "pass", act: r.weighted<PassAct>([[8, "merge"], [3, "refuse"], [1, "no-verdict"], [1, "crash"], [1, "forge"]]), hold: hold() })],
      [lean("approval", 3), () => ({ op: "script", role: r.pick(["manager", "supervisor"] as const), act: "chaos", gestures: Array.from({ length: 1 + r.int(2) }, () => ({ gesture: r.pick(GESTURES), ticket: ticket() })) })],
      [3, () => ({ op: "release" })],
      [lean("ci", 8), () => ({ op: "ci", ticket: ticket(), result: r.weighted<"green" | "red" | "running">([[3, "green"], [5, "red"], [2, "running"]]), tests: tests(), when: r.pick(["now", "next", "next"] as const) })],
      [lean("ci", 4), () => ({ op: "base", state: r.weighted<"green" | "red" | "missing">([[3, "green"], [4, "red"], [1, "missing"]]), tests: tests() })],
      [lean("ci", 3), () => ({ op: "conflict", ticket: ticket() })],
      [lean("approval", 9), () => ({ op: "chef", ticket: ticket(), answer: r.weighted<"merge" | "gesture-merge" | "words" | "noise">([[5, "merge"], [2, "gesture-merge"], [2, "words"], [1, "noise"]]), lift: r.chance(0.85) })],
      [lean("approval", 2), () => ({ op: "unpark", ticket: ticket() })],
      [lean("approval", 4), () => ({ op: "push", ticket: ticket() })],
      [2, () => ({ op: "advance" })],
      [lean("network", 5), () => ({ op: "net", calls: 1 + r.int(4), landed: r.chance(0.5), reads: r.chance(0.5) })],
      [lean("network", 4), () => ({ op: "git-fail", times: 1 + r.int(4), mode: r.pick(["network", "network", "rejected"] as const) })],
      [lean("network", 2), () => ({ op: "merge-fail", times: 1 + r.int(2) })],
    ])();
  while (steps.length < length) steps.push(make());
  return steps;
}

export const describe = (step: Step): string => JSON.stringify(step);
