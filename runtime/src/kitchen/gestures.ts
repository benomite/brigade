// The kitchen's two services (`../ticket-store/`, `../code-host/`) put side by side as the one set of gestures an agent's answer is applied with.
import type { CodeHost } from "../code-host/host.ts";
import type { TicketStore } from "../ticket-store/store.ts";
import type { Issue } from "./decide.ts";
import { blockedLast } from "../ask-chef.ts";
import { asksTheChef } from "../shared/design/decisions.ts";

// What the supervisor sees of the base branch (the last completed run of each workflow, whatever its name and trigger; its last merge) and of each parked ticket (its last comment). A read that fails says why.
export async function mainFacts(act: Pick<Gestures, "comments" | "baseFacts">, base: string, issues: Issue[], mask: (raw: string) => string = (raw) => raw, local?: Parameters<Gestures["baseFacts"]>[2]): Promise<{ main: string; parked: string[] }> {
  // A ticket the supervisor blocked on the chef's card is read too, by its last word, so it goes back on the rail once its cause is gone (#6059); and one parked for the chef that asks nothing (#6433).
  const parked = issues.filter((one) => one.labels.includes("parked") || (one.labels.includes("parked:chef") && !one.labels.includes("approved"))).map(async (one) => {
    const said = await act.comments(one.number).catch(() => []), last = said.at(-1)?.body;
    const no = !one.labels.includes("parked") && !asksTheChef(said); // a park for the chef that asks nothing: the kitchen's failure, repaired without the chef
    if (!no && !one.labels.includes("parked") && !blockedLast(last)) return [];
    return [`#${one.number}: ${no ? "NO QUESTION: it is parked for the chef, but no comment asks the chef anything; put it back on the rail (`unpark`), or ask the chef the real question (`chef`). Its last comment: " : ""}${last?.slice(0, 1500) ?? "(no comment)"}${stuckEpic(one, issues) ? "\nSTUCK: this epic has no open child, so it waits for nothing; open the missing child (split on this epic)." : ""}`];
  });
  return { main: await act.baseFacts(base, mask, local), parked: (await Promise.all(parked)).flat() };
}

// A parked epic with no open child of its own is not waiting for a ticket: the child it names does not exist.
export const stuckEpic = (epic: Issue, issues: Issue[]): boolean => epic.labels.includes("epic") && !issues.some((one) => one.epic === epic.number);

export type Gestures = TicketStore & CodeHost;
