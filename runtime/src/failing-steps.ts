// A step of the turn that fails the same way for an hour is a defect of the kitchen, not a passing error: the supervisor
// is told, once, and files it (#6402). The same way: the same error, whatever its numbers; a success or another error
// starts the hour again. Each failure is logged as it comes.
type Step = { way: string; error: string; since: number; told?: boolean };
const wayOf = (error: Error) => error.message.replace(/\d+/g, "#");

export function failingSteps(now: () => number, log: (line: string) => void) {
  const steps = new Map<string, Step>();
  return {
    ok: (what: string) => () => steps.delete(what),
    failed: (what: string) => (error: Error) => {
      log(`${what} — ${error.message}`);
      const way = wayOf(error);
      if (steps.get(what)?.way !== way) steps.set(what, { way, error: error.message, since: now() });
    },
    // The steps not told yet that have failed for an hour, a line each for the supervisor, told once said.
    tell: () => [...steps].filter(([, one]) => !one.told && now() - one.since >= 3_600_000 && (one.told = true)).map(([what, one]) => `${what} — ${one.error} (since ${new Date(one.since).toISOString()})`),
  };
}
