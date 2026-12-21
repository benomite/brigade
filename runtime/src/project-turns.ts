// Each project of a station takes its turn on its own (#6153): a slow turn (a proof waiting on its setup, a long GitHub read)
// never delays another project's. At each round every project whose last turn has ended starts a new one at once; one whose
// turn still runs is skipped. When a round starts a turn while another is late, both say so: the station's journal then shows
// each project's turns at their usual pace. A round that starts no turn says nothing: a lone project's long turn is no news.
export function projectTurns(log: (project: string) => (line: string) => void, now: () => number = Date.now) {
  const running = new Map<string, number>(); // the projects whose turn runs, and since when
  return (projects: readonly { name: string; turn: () => Promise<unknown> }[]): void => {
    const at = (since: number) => new Date(since).toISOString();
    const late = [...running].map(([name, since]) => `${name} (since ${at(since)})`);
    const starting = projects.filter(({ name }) => !running.has(name));
    for (const { name, turn } of projects) {
      const since = running.get(name);
      if (since !== undefined) { if (starting.length > 0) log(name)(`turn still running since ${at(since)}: its next turn waits for it, the other projects take theirs`); continue; }
      if (late.length > 0) log(name)(`turn taken at its usual pace, while ${late.join(", ")} ${late.length > 1 ? "are" : "is"} still in a turn`);
      running.set(name, now());
      void turn().catch((error: Error) => log(name)(`turn failed — ${error.message}`)).finally(() => running.delete(name));
    }
  };
}
