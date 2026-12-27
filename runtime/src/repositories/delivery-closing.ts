import type { Gestures, Issue } from "../kitchen/index.ts"; import type { Declared } from "../code-host/index.ts";

export async function closeDelivered(act: Pick<Gestures, "close" | "prBody" | "link">, issue: Issue, delivery: number, providers: Declared): Promise<void> {
  if (issue.epic !== undefined || providers.ticketStore === providers.codeHost) return;
  if (/^Part of \S+\s*$/m.test(await act.prBody(delivery))) return;
  const link = await act.link(delivery);
  await act.close(issue.number, `Delivered: merged${link === "" ? ` (delivery ${delivery})` : ` in ${link}`}.`, "completed");
}
