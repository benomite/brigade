import { ticketingOf, LABELS_OF_ACTIONS, type Written } from "../../actions-github.ts";
import type { ClientOfThePriority } from "../../priority.ts";
import { park as parkTicket } from "../../../../runtime/src/shared/second/parking-writes.ts";
import { AT_THE_ARRIVAL, brandOfWait, type Input } from "../../../../runtime/src/shared/second/parking-words.ts";
export const LABEL_PARKED = LABELS_OF_ACTIONS.cuisine;
export { AT_THE_ARRIVAL, brandOfWait };

export const park = (repository: string, ticket: number, readEntry: Input, _today: Date, client: ClientOfThePriority): Promise<Written> => parkTicket(ticketingOf(client, repository), ticket, readEntry);
