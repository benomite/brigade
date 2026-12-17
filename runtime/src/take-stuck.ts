// A take that throws every turn (a temporary GitHub error, a git that times out) leaves the ticket decided for a take, so no idle line,
// no held comment and no supervisor fact names it: the kitchen waited silently on it. After this many turns in a row it says why (#5961).
import type { Action } from "./kitchen/decide.ts";
import { plainError } from "./take-failure.ts";

export const TAKE_STUCK_TURNS = 3;

export function takeStuck({ comments, comment, mask, log }: { comments: (n: number) => Promise<string[]>; comment: (n: number, body: string, marker: string) => Promise<unknown>; mask: (raw: string) => string; log: (line: string) => void }) {
  const failing = new Map<number, { turns: number; reason: string }>();
  return {
    // The take of `n` threw this turn.
    failed(n: number, error: Error) {
      const reason = plainError(mask(error.message));
      failing.set(n, { turns: (failing.get(n)?.reason === reason ? failing.get(n)!.turns : 0) + 1, reason });
    },
    // Tickets whose take is not decided this turn, or no longer fails, are forgotten; the stuck ones are named, on their ticket once per reason.
    async stuck(decided: readonly Action[], failedNow: ReadonlySet<number>): Promise<Map<number, string>> {
      for (const n of [...failing.keys()]) if (!failedNow.has(n) || !decided.some((action) => action.kind === "take" && action.issue === n)) failing.delete(n);
      const stuck = new Map<number, string>();
      for (const [n, { turns, reason }] of failing) {
        if (turns < TAKE_STUCK_TURNS) continue;
        const why = `its take failed ${turns} turns in a row: ${reason}`;
        stuck.set(n, why);
        const marker = `<!-- kitchen-take-stuck: ${reason} -->`;
        try {
          if (!(await comments(n)).some((body) => body.includes(marker))) await comment(n, `The kitchen tries to take this ticket and fails, no cook starts: ${reason}.`, `\n\n${marker}`);
        } catch (error) { log(`#${n} take stuck, the reason could not be written on it — ${(error as Error).message}`); }
      }
      return stuck;
    },
  };
}
