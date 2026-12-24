// A take that fails (#5611): the ticket never stays `taken` with no cook, which reads as Cooking. The kitchen says on the ticket
// what it could not do, counts a try, and after the last one parks the ticket for the supervisor with the reason.
import { LABELS, triesOf, TRIES_MAX, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/gestures.ts";
import { takeFailedText } from "./shared/take-failed.ts";
import { station } from "./station-pause.ts";
import { gitLimits, Undecided } from "./worktree-git.ts";

// What went wrong, in one line: the last line a command printed (git's `fatal: …`), not the command line it ran.
export const plainError = (message: string): string => {
  const said = message.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !/^Command failed:/.test(line)).at(-1) ?? "no message";
  return said.length > 300 ? `${said.slice(0, 299)}…` : said;
};

// `step`: what the kitchen could not do, as in "the kitchen could not <step>".
export function takeFailures({ act, mask, log }: { act: Gestures; mask: (raw: string) => string; log: (line: string) => void }) {
  return async (issue: Issue, step: string, error: Error): Promise<void> => {
    const n = issue.number, tries = triesOf(issue.labels) + 1;
    const reason = `the kitchen could not ${step}: ${plainError(mask(error.message))}`;
    // A take that failed while the station slept or had no network (within its slowest step, a remote git) counts nothing: it is tried again (#6278).
    if (await station.paused(Date.now() - gitLimits().network)) throw new Undecided(`${reason} — the station slept or had no network meanwhile: no try counted`);
    // The reason first, then the labels: the ticket leaves `taken` only once it says why.
    if (tries >= TRIES_MAX) {
      await act.comment(n, `Parked for the supervisor: its take failed ${tries} times. Last reason: ${reason}`);
      await act.labels(n, [LABELS.parked], [LABELS.taken]);
      return log(`#${n} parked for the supervisor after ${tries} failed takes — ${reason}`);
    }
    await act.comment(n, takeFailedText(tries, TRIES_MAX, reason));
    await act.labels(n, [`try:${tries}`], [LABELS.taken, ...issue.labels.filter((label) => /^try:\d+$/.test(label))]);
    log(`#${n} take failed (try ${tries}/${TRIES_MAX}) — ${reason}`);
  };
}
