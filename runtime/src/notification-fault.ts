// A refusal caused by the fault of #4960 does not count (#5006). An older kitchen delivered an answer to a background
// task's notification as the cook's report, and the pass refused it for that. The kitchen tells it from the stream of the
// cook's last run (kept in `done/`): its real final answer was followed by an answer to a notification (`final-answer.ts`),
// and the description the pass judged holds that answer, not the real one. A real report refused on its content is no fault.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { finalAnswer } from "./final-answer.ts";

// Whether the description judged is the answer to a notification of the ticket's last cook run; false when no such run is kept or readable.
export function notificationFault(done: string, issue: number, description: string): boolean {
  try {
    if (!existsSync(done)) return false;
    const last = readdirSync(done).flatMap((name) => (new RegExp(`^(\\d+)-cook-${issue}$`).exec(name) ?? []).slice(1).map((started) => ({ name, started: Number(started) }))).sort((a, b) => a.started - b.started).at(-1);
    if (last === undefined) return false;
    const { text, late } = finalAnswer(readFileSync(join(done, last.name, "stream.jsonl"), "utf8"));
    return late.trim() !== "" && description.includes(late.trim()) && !description.includes(text.trim());
  } catch { return false; }
}
