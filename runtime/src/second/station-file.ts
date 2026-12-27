import { blockAwaiting, LABELS } from "../shared/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export async function queueOf(store: Pick<TicketStore, "labelled">, now: Date = new Date()): Promise<string> {
  const header = "The project's queue, read by the station just before this turn from the project's tickets only — their labels: what awaits the chef, in the `awaiting` block of `brigade status`. This is your reading: do not run it again.";
  try {
    const entries = new Map<number, { title: string; label: string }>();
    for (const label of [LABELS.parkedChef, LABELS.human]) {
      for (const one of await store.labelled(label, 100)) if (!entries.has(one.number)) entries.set(one.number, { title: one.title, label });
    }
    const file = [...entries].sort(([a], [b]) => a - b).map(([number, { title, label }]) => ({ nom: `#${number}`, titre: clean(title), depuis: null, ligne: label === LABELS.parkedChef ? "parked for the chef: answer on its Todo card or on its issue" : "a human task: see what to do on its issue" }));
    return `${header}\n\n${blockAwaiting({ file, bilans: [], lu: now.toISOString() }).join("\n").trimEnd()}`;
  } catch (error) {
    return `${header}\n\nfile non lue : the project's tickets did not say what awaits the chef\n${error instanceof Error ? error.message : String(error)}`;
  }
}
