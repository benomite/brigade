import { parseArgs } from "node:util";
import type { TicketStore } from "../ticket-store/index.ts";
import { takeHosting, ticketsOf } from "./hosting.ts";

export const USAGE = [
  "usage: station-tickets.ts open --title <title> --body <body> [--label <label>]...",
  "       station-tickets.ts label <n> [--add <label>]... [--remove <label>]...",
].join("\n");

const OPTIONS = { title: { type: "string" }, body: { type: "string" }, label: { type: "string", multiple: true }, add: { type: "string", multiple: true }, remove: { type: "string", multiple: true } } as const;

export async function playTickets(args: readonly string[], store: Pick<TicketStore, "open" | "labels">, tell: (line: string) => void): Promise<number> {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: OPTIONS, allowPositionals: true });
    const [action, ticket] = positionals;
    if (action === "open" && values.title !== undefined && values.body !== undefined && positionals.length === 1) {
      tell(`filed #${await store.open(values.title, values.body, values.label ?? [])}`);
      return 0;
    }
    if (action === "label" && /^[1-9][0-9]*$/.test(ticket ?? "") && positionals.length === 2) {
      await store.labels(Number(ticket), values.add ?? [], values.remove ?? []);
      tell(`#${ticket} labelled`);
      return 0;
    }
  } catch (error) {
    tell(`nothing was written: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  tell(USAGE);
  return 2;
}

if (import.meta.main) {
  const { hosting, rest } = takeHosting(process.argv.slice(2));
  process.exitCode = await playTickets(rest, ticketsOf(hosting), console.log);
}
