// On one provider `Closes #N` in a delivery's description closes the ticket at the merge. When the tickets and the code live with different
// providers nothing does, so the kitchen closes the ticket itself, through the ticket store, with the delivery's link. A delivery that says
// `Part of #N` closes nothing, as on one provider; an epic's child is closed by `closeMergedChild` (epics.ts), whatever the providers.
import type { Gestures } from "./kitchen/gestures.ts"; import type { Declared } from "./code-host/registry.ts";
import type { Issue } from "./kitchen/decide.ts";

export async function closeDelivered(act: Pick<Gestures, "close" | "prBody" | "link">, issue: Issue, delivery: number, providers: Declared): Promise<void> {
  if (issue.epic !== undefined || providers.ticketStore === providers.codeHost) return;
  if (/^Part of \S+\s*$/m.test(await act.prBody(delivery))) return;
  const link = await act.link(delivery);
  await act.close(issue.number, `Delivered: merged${link === "" ? ` (delivery ${delivery})` : ` in ${link}`}.`, "completed");
}
