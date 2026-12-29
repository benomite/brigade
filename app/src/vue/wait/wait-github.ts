import { LABELS_OF_ACTIONS, type Written } from "../../actions-github.ts";
import type { ClientOfThePriority } from "../../priority.ts";
import { refusalOf } from "../../account/board/client.ts";
import { ticketStore, ticketUrl } from "../../ticket-store/provider.ts";
import type { Input } from "./input.ts";
const LABEL_PARKED = LABELS_OF_ACTIONS.cuisine;
const AT_THE_ARRIVAL = "it resumes exactly where it was";

const BRAND = "<!-- brigade:parked";
const dateSaid = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

function brandOfWait({ quoi: what, qui: who }: { quoi: string; qui: string }, relaunch: Date): string {
  const followUp = relaunch.toISOString();
  return [
    `${BRAND} ${JSON.stringify({ what, who, followUp }).replace(/>/g, "\\u003e")} -->`,
    `**PARKED: waits for ${who}.** ${what}`,
    "",
    `- **who**: ${who}`,
    `- **for what**: ${what}`,
    `- **until**: ${dateSaid(followUp)}`,
    "",
    `As long as it carries \`${LABEL_PARKED}\`, the kitchen does not take it. Once \`${LABEL_PARKED}\` is removed, ${AT_THE_ARRIVAL}.`,
  ].join("\n");
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export async function park(repository: string, ticket: number, readEntry: Input, today: Date, client: ClientOfThePriority): Promise<Written> {
  const [an, month, day] = readEntry.relance.split("-").map(Number);
  const body = brandOfWait(readEntry, new Date(an ?? 0, (month ?? 1) - 1, day ?? 1));
  const tickets = ticketStore(client.provider, repository, client.lire, client.ecrire);
  let address = ticketUrl(client.provider, repository, ticket);
  try {
    const workstation = await tickets.comment(ticket, body);
    if (workstation.status !== 201) throw refusalOf("the comment", workstation);
    const url = object(workstation.data).html_url;
    if (typeof url === "string") address = url;
  } catch (error) {
    return { refus: `nothing was changed: GitHub did not take the WAITING comment on #${ticket}`, detail: reason(error) };
  }
  try {
    const pose = await tickets.label(ticket, LABEL_PARKED);
    if (pose.status !== 200) throw refusalOf(`\`${LABEL_PARKED}\``, pose);
  } catch (error) {
    return { refus: `#${ticket} is not parked: its comment is posted, but GitHub did not set \`${LABEL_PARKED}\` — try again`, detail: reason(error) };
  }
  return { fait: `in WAITING on GitHub: #${ticket} awaits ${readEntry.qui}, follow-up on ${readEntry.relance}`, detail: address };
}
