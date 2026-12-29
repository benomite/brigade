import type { Gestures, Issue } from "../kitchen/index.ts"; import type { Declared } from "../code-host/index.ts";
import { LABELS } from "../shared/index.ts";

export const partialDelivery = (body: string) => /^Part of \S+\s*$/m.test(body);

export async function closeAsDelivered(act: Pick<Gestures, "close" | "link" | "labels">, issue: Issue, delivery: number): Promise<void> {
  const link = await act.link(delivery);
  await act.close(issue.number, `Delivered: merged${link === "" ? ` (delivery ${delivery})` : ` in ${link}`}.`, "completed");
  await act.labels(issue.number, [], [LABELS.inPass, LABELS.approved, LABELS.taken, ...issue.labels.filter((label) => /^try:\d+$/.test(label))]);
}

export async function closeDelivered(act: Pick<Gestures, "close" | "prBody" | "link" | "labels">, issue: Issue, delivery: number, providers: Declared): Promise<void> {
  if (issue.epic !== undefined || providers.ticketStore === providers.codeHost) return;
  if (!partialDelivery(await act.prBody(delivery))) await closeAsDelivered(act, issue, delivery);
}
