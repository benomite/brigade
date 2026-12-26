import { lookup } from "node:dns/promises";

export const SLEPT_MS = 2 * 60_000;
const at = (ms: number) => new Date(ms).toISOString(), say = (line: string) => console.log(`${at(Date.now())} kitchen: ${line}`);
export function stationPauses(now = () => Date.now()) {
  const my = { last: 0, pace: 0, lost: 0, back: 0, reached: false };
  const late = (to: number) => my.last !== 0 && to - my.last > my.pace + SLEPT_MS;
  const pauses = {
    reach: () => lookup("github.com").then(Boolean, () => false),
    resumed: () => (my.lost || late(now()) ? now() : my.back),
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
    round: (every: number): Promise<boolean> => {
      const woke = now();
      if (late(woke)) say(`the station slept from ${at(my.last + my.pace)} to ${at(woke)}: that time counts toward no limit, and what failed meanwhile is made again`);
      return Object.assign(my, late(woke) ? { back: woke } : {}, { last: woke, pace: every }), pauses.online();
    },
  };
  return pauses;
}
export const station = stationPauses();
export const awakeSince = (since: number, to = Date.now(), resumed = station.resumed) => to - Math.max(since, resumed());
export function afterAwake(ms: number, fire: () => void): NodeJS.Timeout {
  const from = Date.now(), timer = setTimeout(() => (awakeSince(from) < ms ? timer.refresh() : fire()), ms);
  return timer;
}
