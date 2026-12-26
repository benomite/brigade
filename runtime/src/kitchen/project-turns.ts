// Each project of a station takes its turn on its own (#6153): a slow turn (a proof waiting on its setup, a long GitHub read)
// never delays another project's. At each round every project whose last turn has ended starts a new one at once; one whose
// turn still runs is skipped. When a round starts a turn while another is late, both say so: the station's journal then shows
// each project's turns at their usual pace. A round that starts no turn says nothing: a lone project's long turn is no news.
import { awakeSince, station } from "../supervision/index.ts";
// A turn that has not ended after this long is stuck on a call that never answers (a git, a read, a run): it is left behind and the project takes a new turn,
// else its in-pass tickets would wait for a pass for ever (#6213). It counts from the station's last return from a sleep or a lost network at the earliest: those leave no turn behind (#6278).
export const TURN_LIMIT_MS = 30 * 60_000;
export function projectTurns(log: (project: string) => (line: string) => void, now: () => number = Date.now, resumed = station.resumed) {
  const running = new Map<string, number>(); // the projects whose turn runs, and since when
  return (projects: readonly { name: string; turn: () => Promise<unknown> }[]): void => {
    const at = (since: number) => new Date(since).toISOString();
    for (const [name, since] of running) if (projects.some((one) => one.name === name) && awakeSince(since, now(), resumed) >= TURN_LIMIT_MS) { log(name)(`turn running since ${at(since)} never ended: left behind, the project takes a new turn`); running.delete(name); }
    const late = [...running].map(([name, since]) => `${name} (since ${at(since)})`);
    const starting = projects.filter(({ name }) => !running.has(name));
    for (const { name, turn } of projects) {
      const since = running.get(name);
      if (since !== undefined) { if (starting.length > 0) log(name)(`turn still running since ${at(since)}: its next turn waits for it, the other projects take theirs`); continue; }
      if (late.length > 0) log(name)(`turn taken at its usual pace, while ${late.join(", ")} ${late.length > 1 ? "are" : "is"} still in a turn`);
      const started = now();
      running.set(name, started);
      void turn().catch((error: Error) => log(name)(`turn failed — ${error.message}`)).finally(() => { if (running.get(name) === started) running.delete(name); });
    }
  };
}
