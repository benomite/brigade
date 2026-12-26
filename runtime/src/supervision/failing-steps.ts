// A step of the turn that fails the same way for an hour is a defect of the kitchen, not a passing error: the supervisor
// is told, once, and files it (#6402). The same way: the same error, whatever its numbers; a success or another error
// starts the hour again. Each failure is logged as it comes. The steps are kept in a state file: a restarted kitchen
// neither starts their hour again nor tells them twice.
import { attempt, readState, writeState } from "../shared/index.ts";

type Step = { way: string; error: string; since: number; told?: boolean };
type Say = (line: string) => void;

export function failingSteps(file: string, now: () => number, log: Say) {
  const steps = readState<Record<string, Step>>(file, {}, log);
  const save = () => attempt(() => writeState(file, steps), undefined); // a full disk loses no step held here, and fails no turn
  return {
    ok: (what: string) => () => what in steps && (delete steps[what], save()),
    failed: (what: string) => (error: Error) => {
      log(`${what} — ${error.message}`);
      const way = error.message.replace(/\d+/g, "#");
      if (steps[what]?.way !== way) (steps[what] = { way, error: error.message, since: now() }), save();
    },
    // The steps not told yet that have failed for an hour, a line each for the supervisor, told once said.
    tell: () => {
      const told = Object.entries(steps).filter(([, one]) => !one.told && now() - one.since >= 3_600_000 && (one.told = true));
      return save(), told.map(([what, one]) => `${what} — ${one.error} (since ${new Date(one.since).toISOString()})`);
    },
  };
}
