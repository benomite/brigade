import { parseActions } from "../kitchen/index.ts";
import { LABELS, inputRead, park, unpark, type Ticketing } from "../shared/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
import { linksOf } from "../code-host/index.ts";
import type { HostName } from "../code-host/links.ts";

export const ACTIONS_WORDS = [
  "You hold no access to the code host. To file, label, park or unpark a ticket, end your answer with one ```json block of the form",
  '{"actions": [{"open": {"title": "…", "body": "…", "labels": ["…"]}}, {"labels": 12, "add": ["…"], "remove": ["…"]}, {"park": 12, "who": "…", "what": "…", "until": "YYYY-MM-DD"}, {"unpark": 12}]}',
  "The station applies them with its own access, after your answer, and writes under it what was done or why nothing was. At most 20 actions.",
].join("\n");

const MAX_ACTIONS = 20;
const MISSING_LABEL = /not exist|not find|could not resolve|404/i;
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const ticketingOf = (store: Pick<TicketStore, "comment" | "labels">, ticketStore: HostName, ticketsRepo: string): Ticketing => ({
  service: ticketStore === "gitlab" ? "GitLab" : "GitHub",
  address: (ticket) => linksOf(ticketStore, ticketsRepo).issue(ticket),
  comment: async (ticket, body) => {
    await store.comment(ticket, "", body);
    return undefined;
  },
  label: (ticket, name) => store.labels(ticket, [name]),
  unlabel: async (ticket, name) => {
    try {
      await store.labels(ticket, [], [name]);
      return true;
    } catch (error) {
      if (MISSING_LABEL.test(reason(error))) return false;
      throw error;
    }
  },
});

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);
const isTicket = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
const text = (value: unknown) => (typeof value === "string" ? value : "");

async function applied(action: Record<string, unknown>, store: Pick<TicketStore, "open" | "labels">, tickets: Ticketing, today: Date): Promise<string> {
  const { open, labels, park: parked, unpark: unparked } = action;
  if (typeof open === "object" && open !== null) {
    const { title, body, labels: asked } = open as Record<string, unknown>;
    if (text(title).trim() === "" || text(body).trim() === "") return "nothing was written: a ticket to file needs a title and a body";
    return `filed #${await store.open(text(title), text(body), strings(asked))}`;
  }
  if (isTicket(labels)) {
    const [add, remove] = [strings(action.add), strings(action.remove)];
    if (add.includes(LABELS.parkedChef) || add.includes(LABELS.parked)) return "nothing was written: park a ticket with a `park` action";
    await store.labels(labels, add, remove);
    return `#${labels} labelled`;
  }
  if (isTicket(parked)) {
    const input = inputRead({ quoi: action.what, qui: action.who, relance: action.until }, today);
    if ("refus" in input) return input.refus;
    const written = await park(tickets, parked, input);
    return "fait" in written ? written.fait : `${written.refus} — ${written.detail}`;
  }
  if (isTicket(unparked)) {
    const written = await unpark(tickets, unparked);
    return "fait" in written ? written.fait : `${written.refus} — ${written.detail}`;
  }
  return "nothing was written: this action is not one of open, labels, park, unpark";
}

export async function applyActions(answer: string, store: Pick<TicketStore, "open" | "labels">, tickets: Ticketing, today: Date = new Date()): Promise<string> {
  const actions = parseActions(answer);
  if (actions === null) return answer;
  const fences = [...answer.matchAll(/```json\s*\n[\s\S]*?\n\s*```/g)];
  const last = fences.at(-1)!;
  const said = `${answer.slice(0, last.index)}${answer.slice(last.index + last[0].length)}`.trim();
  const lines: string[] = [];
  for (const action of actions.slice(0, MAX_ACTIONS)) {
    try {
      lines.push(typeof action === "object" && action !== null ? await applied(action as Record<string, unknown>, store, tickets, today) : "nothing was written: an action is an object");
    } catch (error) {
      lines.push(`nothing was written: ${reason(error)}`);
    }
  }
  if (actions.length > MAX_ACTIONS) lines.push(`only the first ${MAX_ACTIONS} actions were read`);
  return [said, ...(lines.length === 0 ? [] : ["", ...lines.map((line) => `- ${line}`)])].join("\n").trim();
}
