import { triesOf, TRIES_MAX, type Issue, type Gestures } from "../kitchen/index.ts";
import { takeFailedText, gitLimits, Undecided, LABELS } from "../shared/index.ts";
import { station } from "./station-pause.ts";

export const plainError = (message: string): string => {
  const said = message.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !/^Command failed:/.test(line)).at(-1) ?? "no message";
  return said.length > 300 ? `${said.slice(0, 299)}…` : said;
};

export function takeFailures({ act, mask, log }: { act: Gestures; mask: (raw: string) => string; log: (line: string) => void }) {
  return async (issue: Issue, step: string, error: Error): Promise<void> => {
    const n = issue.number, tries = triesOf(issue.labels) + 1;
    const reason = `the kitchen could not ${step}: ${plainError(mask(error.message))}`;
    if (await station.paused(Date.now() - gitLimits().network)) throw new Undecided(`${reason} — the station slept or had no network meanwhile: no try counted`);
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
