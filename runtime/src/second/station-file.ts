// The queue of the project, read for the station's second by a `SessionStart` hook (hook-of-the-file.ts): what awaits the chef, from
// GitHub alone with the station's own `gh`, as the computer's `file.ts` gives it. The two read the same entries — an open issue labelled
// `parked:chef` or `human` — and give the same `awaiting` block, edges included; an unreadable queue says so instead of failing, and the hook
// always exits 0: it never blocks the session. `node station-file.ts <name> <repository> <gh>`.
import { ghCli } from "../code-host/github/gh.ts";
import { gestures } from "../code-host/registry.ts";
import { LABELS } from "../shared/labels.ts";
import { EVENT, type Target } from "../shared/second/hook-of-the-file.ts";
import type { TicketStore } from "../ticket-store/store.ts";

export type Waiting = { number: number; title: string; label: string };

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

// The `awaiting` block: one line per ticket, oldest first, or the line that says nothing awaits the chef.
export function blockOfChef(entries: readonly Waiting[]): string {
  const lines = entries.length === 0 ? ["nothing awaits the chef"] : [...entries].sort((a, b) => a.number - b.number).map((one) => `#${one.number} ${clean(one.title)} — ${one.label === LABELS.parkedChef ? "parked for the chef: answer on its Todo card or on its issue" : "a human task: see what to do on its issue"}`);
  return ["awaiting", ...lines, "end awaiting"].join("\n");
}

export function contextOfTheFile(target: Target, reading: { block: string } | { reason: string }): string {
  const header = `The project's queue, read by the station at the start of this session (or after a compaction) from GitHub only — the issues of the project and their labels: what awaits the chef, in the \`awaiting\` block of \`brigade ${target.nom} status\`. This is your reading: do not run it again. You run on the station, with the computer off or asleep: GitHub is reached with \`gh\` (the station's own access), and no gestures command is given — file a ticket with \`gh issue create\`.`;
  return "block" in reading ? `${header}\n\n${reading.block}` : `${header}\n\nfile non lue : GitHub n'a pas rendu ce qui attend le chef\n${reading.reason}`;
}

export async function readTheFile(store: Pick<TicketStore, "labelled">): Promise<{ block: string } | { reason: string }> {
  try {
    const entries: Waiting[] = [];
    for (const label of [LABELS.parkedChef, LABELS.human]) {
      for (const one of await store.labelled(label, 100)) if (!entries.some((seen) => seen.number === one.number)) entries.push({ number: one.number, title: one.title, label });
    }
    return { block: blockOfChef(entries) };
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
}

if (import.meta.main) {
  const [name, repository, gh] = process.argv.slice(2);
  const target: Target = { nom: name ?? "", ...(repository ? { depot: repository } : {}) };
  const reading = repository ? await readTheFile(gestures(ghCli(gh || "gh", process.env), repository)) : { reason: "no repository for this project" };
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: contextOfTheFile(target, reading) } })}\n`);
  process.exit(0);
}
