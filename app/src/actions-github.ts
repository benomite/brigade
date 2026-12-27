import { LABELS } from "../../runtime/src/shared/labels.ts";
import type { Written } from "../../runtime/src/shared/second/parking-command.ts";
import { unpark as unparkTicket, type Ticketing } from "../../runtime/src/shared/second/parking-writes.ts";
import { refusalOf } from "./account/board/client.ts";
import { ticketStore, ticketUrl } from "./ticket-store/provider.ts";
import type { ClientOfThePriority } from "./priority.ts";

export type { Written };
export const LABELS_OF_ACTIONS = { cuisine: LABELS.parked } as const;

// Ce que la vue demande et qui n'a aucun fait sur GitHub qu'une station lise.
export const WITHOUT_DONE = {
  carte: "nothing was posted: a card of TODO is answered on its issue on GitHub — the station reads the issue, not the app",
} as const;

export const ticketingOf = (client: ClientOfThePriority, repository: string): Ticketing => {
  const tickets = ticketStore(client.provider, repository, client.lire, client.ecrire);
  return {
    service: client.provider === "gitlab" ? "GitLab" : "GitHub",
    address: (ticket) => ticketUrl(client.provider, repository, ticket),
    comment: async (ticket, body) => {
      const answer = await tickets.comment(ticket, body);
      if (answer.status !== 201) throw refusalOf("the comment", answer);
      const url = (answer.data as { html_url?: unknown } | null)?.html_url;
      return typeof url === "string" ? url : undefined;
    },
    label: async (ticket, name) => {
      const answer = await tickets.label(ticket, name);
      if (answer.status !== 200) throw refusalOf(`\`${name}\``, answer);
    },
    unlabel: async (ticket, name) => {
      const answer = await tickets.unlabel(ticket, name);
      if (answer.status !== 200 && answer.status !== 404) throw refusalOf(`the removal of \`${name}\``, answer);
      return answer.status === 200;
    },
  };
};

export const unpark = (repository: string, ticket: number, client: ClientOfThePriority): Promise<Written> => unparkTicket(ticketingOf(client, repository), ticket);
