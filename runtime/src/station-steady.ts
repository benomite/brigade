// The supervisor judges a kitchen that runs. Right after the station wakes from sleep, or while it cannot reach GitHub, what it
// would read is the sleep or the outage (ages that jumped, reads that failed), not a defect: it is not launched then, and an
// answer that ends then is not applied, so no defect is filed and nothing is parked for the chef (#6277).
import type { KitchenOptions } from "./kitchen/kitchen.ts";

const OFFLINE = /error connecting to|no such host|could not resolve|internet connection|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH/i;

// `awake` stops while the station sleeps (performance.now): the wall clock running ahead of it by over a minute is a sleep.
export function stationSteady(options: KitchenOptions) {
  const wall = options.now ?? Date.now, awake = options.awake ?? options.now ?? (() => performance.now());
  let [ahead, since, why, said] = [wall() - awake(), -1e15, "", ""];
  const hold = (reason: string) => void ((since = wall()), (why = `the station ${reason}`));
  const held = () => {
    const gap = wall() - awake() - ahead;
    ahead += gap;
    if (gap > 60_000) hold("woke from sleep less than 15 minutes ago");
    const holding = wall() - since < 15 * 60_000 ? why : "";
    if (holding && holding !== said) options.log(`the supervisor waits: ${holding}`);
    return (said = holding);
  };
  return {
    held,
    // GitHub, as the kitchen reads it: a read that fails for want of a network is remembered.
    gh: ((args, input) => options.gh(args, input).catch((error: Error) => { if (OFFLINE.test(error?.message)) hold("could not reach GitHub in the last 15 minutes"); throw error; })) as KitchenOptions["gh"],
    unless: <T>(kind: string, actions: T[]): T[] => (kind === "supervisor" && held() ? (options.log(`the supervisor's answer is not applied: ${said}`), []) : actions),
  };
}
