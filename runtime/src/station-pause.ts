// A computer whose station sleeps or loses its network pauses its kitchen instead of failing (#6278). A limit counts from the
// station's last return from a pause at the earliest (`resumed`), and what failed during one (a run, a proof, a take) counts no
// try, parks nothing and files nothing: it is made again once the network is back (`paused`). A sleep shows as a round of the
// kitchen far later than its pace; a lost network, as the station's resolver no longer finding the code host once it has found
// it: a station that never could, or a process that runs no rounds (a test), is never paused for it.
import { lookup } from "node:dns/promises";

export const SLEPT_MS = 2 * 60_000; // a round this much later than its pace: the computer slept, the kitchen did not
const at = (ms: number) => new Date(ms).toISOString(), say = (line: string) => console.log(`${at(Date.now())} kitchen: ${line}`);
export function stationPauses(now = () => Date.now()) {
  // `last` and `pace`: the last round and its pace; `lost`: since when the network is lost, else 0; `back`: the end of the last pause.
  const my = { last: 0, pace: 0, lost: 0, back: 0, reached: false };
  const late = (to: number) => my.last !== 0 && to - my.last > my.pace + SLEPT_MS;
  const pauses = {
    reach: () => lookup("github.com").then(Boolean, () => false),
    // When the station last came back from a sleep or a lost network; now, while it is in one.
    resumed: () => (my.lost || late(now()) ? now() : my.back),
    // Whether the station slept or had no network since `since`, its network asked again now: what failed then is undecided.
    paused: async (since: number) => !(await pauses.online()) || pauses.resumed() > since,
    online: async (): Promise<boolean> => {
      if (my.last === 0) return true;
      const ok = await pauses.reach(), lost = my.lost;
      my.reached ||= ok;
      if (ok === !lost || !my.reached) return !lost;
      say(ok ? `the network is back, lost since ${at(lost)}: the kitchen takes its turns again, and what failed meanwhile is made again` : "the station has no network: its kitchen pauses, and nothing counts until it is back");
      Object.assign(my, ok ? { lost: 0, back: now() } : { lost: now() });
      return !my.lost;
    },
    // A round of the kitchen, `every` ms after the last: whether it serves its projects now.
    round: (every: number): Promise<boolean> => {
      const woke = now();
      if (late(woke)) say(`the station slept from ${at(my.last + my.pace)} to ${at(woke)}: that time counts toward no limit, and what failed meanwhile is made again`);
      return Object.assign(my, late(woke) ? { back: woke } : {}, { last: woke, pace: every }), pauses.online();
    },
  };
  return pauses;
}
export const station = stationPauses();
// The time since `since` that counts toward a limit: none of a sleep or a lost network, nor of what came before it.
export const awakeSince = (since: number, to = Date.now(), resumed = station.resumed) => to - Math.max(since, resumed());
// Calls `fire` once `ms` count since now, as `awakeSince` counts them.
export function afterAwake(ms: number, fire: () => void): NodeJS.Timeout {
  const from = Date.now(), timer = setTimeout(() => (awakeSince(from) < ms ? timer.refresh() : fire()), ms);
  return timer;
}
