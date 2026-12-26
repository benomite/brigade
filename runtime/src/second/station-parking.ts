// The parking command of the station's second: the same command, words and exit codes as the computer's (parking-command.ts), written
// on the ticket through the ticket store with the station's own `gh`. The comment is the one the app writes (parking-words.ts
// `brandOfWait`), so a ticket the second parked from the station reads the same on the board.
//   node station-parking.ts park <owner>/<repo>#<n> --who <who> --what <what> --until <YYYY-MM-DD>
//   node station-parking.ts unpark <owner>/<repo>#<n>
// `context <repository>` is the SessionStart hook (hook-of-parking.ts): it tells the second the exact command.
import { ghCli } from "../code-host/github/gh.ts";
import { gestures } from "../code-host/registry.ts";
import { LABELS } from "../shared/labels.ts";
import { EVENT } from "../shared/second/hook-of-the-file.ts";
import { context, playParking, type Written } from "../shared/second/parking-command.ts";
import { brandOfWait, type Input } from "../shared/second/parking-words.ts";
import type { TicketStore } from "../ticket-store/store.ts";

type Store = Pick<TicketStore, "comment" | "labels">;
// The labels the kitchen reads as parked, `parked` first: removing it unparks (app/src/actions-github.ts says the same).
const PARKED = [LABELS.parked, LABELS.parkedChef, "waiting", "blocked-on-human"];
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function park(store: Store, repository: string, ticket: number, input: Input): Promise<Written> {
  const [year, month, day] = input.relance.split("-").map(Number);
  try {
    // The brand is posted as given, through `marker`: the store makes the markers of its own text inert, and a parking brand must stay one.
    await store.comment(ticket, "", brandOfWait(input, new Date(year ?? 0, (month ?? 1) - 1, day ?? 1)));
  } catch (error) {
    return { refus: `nothing was changed: GitHub did not take the WAITING comment on #${ticket}`, detail: reason(error) };
  }
  try {
    await store.labels(ticket, [LABELS.parked]);
  } catch (error) {
    return { refus: `#${ticket} is not parked: its comment is posted, but GitHub did not set \`${LABELS.parked}\` — try again`, detail: reason(error) };
  }
  return { fait: `in WAITING on GitHub: #${ticket} awaits ${input.qui}, follow-up on ${input.relance}`, detail: `https://github.com/${repository}/issues/${ticket}` };
}

export async function unpark(store: Store, repository: string, ticket: number): Promise<Written> {
  for (const removed of PARKED) {
    try {
      await store.labels(ticket, [], [removed]);
    } catch (error) {
      // A label of before that the repository never had: `parked` is removed, the ticket is no longer parked by the others.
      if (removed !== LABELS.parked && /not exist|not find|could not resolve|404/i.test(reason(error))) continue;
      const already = removed === LABELS.parked ? "nothing was changed:" : `\`${LABELS.parked}\` is removed, but`;
      return { refus: `${already} GitHub did not remove \`${removed}\` from #${ticket}`, detail: reason(error) };
    }
  }
  return { fait: `back to the kitchen on GitHub: #${ticket} no longer carries \`${LABELS.parked}\` — it resumes exactly where it was`, detail: `https://github.com/${repository}/issues/${ticket}` };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "context") {
    try {
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: context(args[1] ?? "", process.execPath, import.meta.filename) } })}\n`);
    } catch {}
    process.exit(0);
  }
  // The repository is the command's own argument: the store is built once it is read.
  const storeOf = (repository: string): Store => gestures(ghCli("gh", process.env), repository);
  process.exitCode = await playParking(args, {
    park: (gitlab, repository, ticket, input) => (gitlab ? null : park(storeOf(repository), repository, ticket, input)),
    unpark: (gitlab, repository, ticket) => (gitlab ? null : unpark(storeOf(repository), repository, ticket)),
    today: new Date(),
    tell: (line) => console.log(line),
    retell: (line) => console.error(line),
  });
}
