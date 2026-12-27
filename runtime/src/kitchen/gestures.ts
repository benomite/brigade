import type { CodeHost } from "../code-host/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
import type { Issue } from "./decide.ts";
import { blockedLast } from "./ask-chef.ts";
import { asksTheChef } from "../shared/index.ts";

export async function mainFacts(act: Pick<Gestures, "comments" | "baseFacts">, base: string, issues: Issue[], mask: (raw: string) => string = (raw) => raw, local?: Parameters<Gestures["baseFacts"]>[2]): Promise<{ main: string; parked: string[] }> {
  const parked = issues.filter((one) => one.labels.includes("parked") || (one.labels.includes("parked:chef") && !one.labels.includes("approved"))).map(async (one) => {
    const said = await act.comments(one.number).catch(() => []), last = said.at(-1)?.body;
    const no = !one.labels.includes("parked") && !asksTheChef(said);
    if (!no && !one.labels.includes("parked") && !blockedLast(last)) return [];
    return [`#${one.number}: ${no ? "NO QUESTION: it is parked for the chef, but no comment asks the chef anything; put it back on the rail (`unpark`), or ask the chef the real question (`chef`). Its last comment: " : ""}${last?.slice(0, 1500) ?? "(no comment)"}${stuckEpic(one, issues) ? "\nSTUCK: this epic has no open child, so it waits for nothing; open the missing child (split on this epic)." : ""}`];
  });
  return { main: await act.baseFacts(base, mask, local), parked: (await Promise.all(parked)).flat() };
}

export const stuckEpic = (epic: Issue, issues: Issue[]): boolean => epic.labels.includes("epic") && !issues.some((one) => one.epic === epic.number);

export type Gestures = TicketStore & CodeHost;
