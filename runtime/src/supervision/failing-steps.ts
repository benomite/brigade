import { attempt, readState, writeState } from "../shared/index.ts";

type Step = { way: string; error: string; since: number; told?: boolean };
type Say = (line: string) => void;

export function failingSteps(file: string, now: () => number, log: Say) {
  const steps = readState<Record<string, Step>>(file, {}, log);
  const save = () => attempt(() => writeState(file, steps), undefined);
  return {
    ok: (what: string) => () => what in steps && (delete steps[what], save()),
    failed: (what: string) => (error: Error) => {
      log(`${what} — ${error.message}`);
      const way = error.message.replace(/\d+/g, "#");
      if (steps[what]?.way !== way) (steps[what] = { way, error: error.message, since: now() }), save();
    },
    tell: () => {
      const told = Object.entries(steps).filter(([, one]) => !one.told && now() - one.since >= 3_600_000 && (one.told = true));
      return save(), told.map(([what, one]) => `${what} — ${one.error} (since ${new Date(one.since).toISOString()})`);
    },
  };
}
