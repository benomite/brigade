import { awakeSince, station } from "../supervision/index.ts";
export const TURN_LIMIT_MS = 30 * 60_000;
export function projectTurns(log: (project: string) => (line: string) => void, now: () => number = Date.now, resumed = station.resumed) {
  const running = new Map<string, number>();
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
