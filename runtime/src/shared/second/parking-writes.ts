import { LABELS } from "../labels.ts";
import type { Written } from "./parking-command.ts";
import { brandOfWait, type Input } from "./parking-words.ts";

export type Ticketing = {
  service: string;
  address: (ticket: number) => string;
  comment: (ticket: number, body: string) => Promise<string | undefined>;
  label: (ticket: number, name: string) => Promise<void>;
  unlabel: (ticket: number, name: string) => Promise<boolean>;
};

const PARKED_BEFORE = ["waiting", "blocked-on-human"];
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function park(tickets: Ticketing, ticket: number, input: Input): Promise<Written> {
  const [year, month, day] = input.relance.split("-").map(Number);
  let address = tickets.address(ticket);
  try {
    address = (await tickets.comment(ticket, brandOfWait(input, new Date(year ?? 0, (month ?? 1) - 1, day ?? 1)))) ?? address;
  } catch (error) {
    return { refus: `nothing was changed: ${tickets.service} did not take the WAITING comment on #${ticket}`, detail: reason(error) };
  }
  try {
    await tickets.label(ticket, LABELS.parked);
  } catch (error) {
    return { refus: `#${ticket} is not parked: its comment is posted, but ${tickets.service} did not set \`${LABELS.parked}\` — try again`, detail: reason(error) };
  }
  return { fait: `in WAITING on ${tickets.service}: #${ticket} awaits ${input.qui}, follow-up on ${input.relance}`, detail: address };
}

export async function unpark(tickets: Ticketing, ticket: number): Promise<Written> {
  const gone: string[] = [];
  for (const removed of [LABELS.parked, LABELS.parkedChef, ...PARKED_BEFORE]) {
    try {
      if (await tickets.unlabel(ticket, removed)) gone.push(removed);
    } catch (error) {
      const already = removed === LABELS.parked ? "nothing was changed:" : `\`${LABELS.parked}\` is removed, but`;
      return { refus: `${already} ${tickets.service} did not remove \`${removed}\` from #${ticket}`, detail: reason(error) };
    }
  }
  const kept = gone.filter((name) => name === LABELS.parked || name === LABELS.parkedChef);
  const names = (kept.length > 0 ? kept : [LABELS.parked]).map((name) => `\`${name}\``).join(" and ");
  return { fait: `back to the kitchen on ${tickets.service}: #${ticket} no longer carries ${names} — it resumes exactly where it was`, detail: tickets.address(ticket) };
}
