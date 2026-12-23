// The supervisor judges a kitchen that runs. Right after the station wakes from sleep, or while it cannot reach GitHub, what it
// would read is the sleep or the outage (ages that jumped, reads that failed), not a defect: it is not launched then, and an
// answer that ends then is not applied, so no defect is filed and nothing is parked for the chef. A ticket that waits (its proof
// made or queued, an open ticket it depends on) is not stuck: no supervisor puts it on the chef's card, blocks or parks it (#6277).
import type { AgentAction } from "./kitchen/agents.ts";
import type { Issue } from "./kitchen/decide.ts";
import type { Gh } from "./kitchen/github.ts";

const OFFLINE = /error connecting to|no such host|could not resolve|internet connection|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH/i;

// `awake` stops while the station sleeps (performance.now): the wall clock running ahead of it by over a minute is a sleep.
export function stationSteady(clock: { wall: () => number; awake: () => number }, log: (line: string) => void) {
  let ahead = clock.wall() - clock.awake(), woke = -1e15, offline = -1e15, said = "";
  const held = () => {
    const now = clock.wall(), gap = now - clock.awake() - ahead;
    [ahead, woke] = [ahead + gap, gap > 60_000 ? now : woke];
    const why = now - woke < 15 * 60_000 ? "the station woke from sleep less than 15 minutes ago" : now - offline < 15 * 60_000 ? "the station could not reach GitHub in the last 15 minutes" : "";
    if (why !== said && why) log(`the supervisor waits: ${why}`);
    return (said = why);
  };
  // A refused gesture keeps its place in the answer, which a stopped split replays from its index: it is logged as ignored, with why.
  const refused = (n: number) => ({ refused: `#${n} waits for its proof or a ticket it depends on: it is not stuck` }) as unknown as AgentAction;
  return {
    held,
    // GitHub, as the kitchen reads it: a read that fails for want of a network is remembered.
    watch: (gh: Gh): Gh => (args, input) => gh(args, input).catch((error: Error) => { if (OFFLINE.test(error?.message)) offline = clock.wall(); throw error; }),
    answer(kind: string, actions: AgentAction[], issues: ReadonlyMap<number, Issue>, proofs: readonly number[]): AgentAction[] {
      if (kind !== "supervisor") return actions;
      if (held()) return log(`the supervisor's answer is not applied: ${said}`), [];
      const waits = (n?: number) => n !== undefined && (proofs.includes(n) || !!issues.get(n)?.dependsOn.some((d) => issues.has(d)));
      const on = (action: AgentAction) => ("chef" in action ? action.chef : "blocked" in action ? action.blocked : "park" in action && !action.after?.length ? action.park : undefined);
      return actions.map((action) => (waits(on(action)) ? refused(on(action) as number) : action));
    },
  };
}
