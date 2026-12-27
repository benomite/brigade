import { join } from "node:path";
import { readText, readState, writeState, planComment, planIn } from "../shared/index.ts";
import { inert } from "../design/index.ts";
import type { Gestures } from "./gestures.ts";
import type { Run } from "./runs.ts";

type Posted = { id: number; body: string };
type Block = { type?: string; text?: unknown };

export function cookText(stream: string): string {
  const said: string[] = [];
  for (const line of readText(stream).split("\n")) {
    try {
      const event = JSON.parse(line) as { type?: string; parent_tool_use_id?: string | null; message?: { content?: unknown } };
      if (event.type !== "assistant" || (event.parent_tool_use_id ?? null) !== null || !Array.isArray(event.message?.content)) continue;
      for (const block of event.message.content as Block[]) if (block.type === "text" && typeof block.text === "string") said.push(block.text);
    } catch {}
  }
  return said.join("\n");
}

export function cookPlans({ act, mask, log }: { act: Pick<Gestures, "writeNote">; mask: (text: string) => string; log: (line: string) => void }) {
  return async (runs: readonly Run[]): Promise<void> => {
    for (const run of runs) {
      if (run.kind !== "cook" || run.issue === null) continue;
      const steps = planIn(cookText(join(run.dir, "stream.jsonl")));
      if (steps === null) continue;
      const file = join(run.dir, "plan.json");
      const posted = readState<Posted | null>(file, null, log);
      const body = inert(mask(planComment(steps)));
      if (posted?.body === body) continue;
      try {
        writeState(file, { id: await act.writeNote(run.issue, body, posted?.id), body });
      } catch (error) {
        if (posted !== null && (error as { gone?: boolean }).gone === true) writeState(file, null);
        log(`#${run.issue} its cook's plan was not written — ${(error as Error).message}`);
      }
    }
  };
}
