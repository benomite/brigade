// Each project of a station takes its turn on its own (#6153): a slow turn (a proof waiting on its setup, a long GitHub read)
// never delays another project's. At each round every project whose last turn has ended starts a new one at once; one whose
// turn still runs is skipped, and says so. While a turn is late, every other turn that starts says so too: the station's
// journal then shows each project's turns at their usual pace.
export function projectTurns(log: (project: string) => (line: string) => void, now: () => number = Date.now) {
  const running = new Map<string, number>(); // the projects whose turn runs, and since when
  return (projects: readonly { name: string; turn: () => Promise<unknown> }[]): void => {
    const at = (since: number) => new Date(since).toISOString();
    const late = [...running].map(([name, since]) => `${name} (since ${at(since)})`);
    for (const { name, turn } of projects) {
      const since = running.get(name);
      if (since !== undefined) { log(name)(`turn still running since ${at(since)}: its next turn waits for it, the other projects take theirs`); continue; }
      if (late.length > 0) log(name)(`turn taken at its usual pace, while ${late.join(", ")} ${late.length > 1 ? "are" : "is"} still in a turn`);
      running.set(name, now());
      void turn().catch((error: Error) => log(name)(`turn failed — ${error.message}`)).finally(() => running.delete(name));
    }
  };
}
