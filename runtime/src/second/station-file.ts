import { fileURLToPath } from "node:url";
import { blockAwaiting, EVENT, LABELS } from "../shared/index.ts";
import type { Target } from "../shared/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
import { takeHosting, ticketsOf } from "./hosting.ts";

type Reading = { block: string } | { reason: string };
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export function contextOfTheFile(target: Target, reading: Reading, tickets: string): string {
  const header = `The project's queue, read by the station at the start of this session (or after a compaction) from the project's tickets only — their labels: what awaits the chef, in the \`awaiting\` block of \`brigade ${target.nom} status\`. This is your reading: do not run it again. You run on the station, with the computer off or asleep, and no gestures command is given: file or label a ticket with \`${tickets} open --title '<title>' --body '<body>' [--label <label>]...\` and \`${tickets} label <n> [--add <label>]... [--remove <label>]...\`; it prints the ticket's number or says why nothing was written.`;
  return "block" in reading ? `${header}\n\n${reading.block}` : `${header}\n\nfile non lue : the project's tickets did not say what awaits the chef\n${reading.reason}`;
}

export async function readTheFile(store: Pick<TicketStore, "labelled">, now: Date = new Date()): Promise<Reading> {
  try {
    const entries = new Map<number, { title: string; label: string }>();
    for (const label of [LABELS.parkedChef, LABELS.human]) {
      for (const one of await store.labelled(label, 100)) if (!entries.has(one.number)) entries.set(one.number, { title: one.title, label });
    }
    const file = [...entries].sort(([a], [b]) => a - b).map(([number, { title, label }]) => ({ nom: `#${number}`, titre: clean(title), depuis: null, ligne: label === LABELS.parkedChef ? "parked for the chef: answer on its Todo card or on its issue" : "a human task: see what to do on its issue" }));
    return { block: blockAwaiting({ file, bilans: [], lu: now.toISOString() }).join("\n").trimEnd() };
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
}

if (import.meta.main) {
  try {
    const { hosting, file, rest } = takeHosting(process.argv.slice(2));
    const tickets = [process.execPath, fileURLToPath(new URL("./station-tickets.ts", import.meta.url)), "--hosting", file].map((word) => `'${word}'`).join(" ");
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: contextOfTheFile({ nom: rest[0] ?? "" }, await readTheFile(ticketsOf(hosting)), tickets) } })}\n`);
  } catch {}
  process.exit(0);
}
