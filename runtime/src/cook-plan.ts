// A cook's plan on its ticket (#4052): at each turn, the last `PLAN:` block the cook wrote in its own messages (not a
// subagent's) is kept in one comment of the kitchen's, posted the first time and edited when the plan changes. What was
// posted is in the run's folder (`plan.json`), so a restarted kitchen edits the same comment, and a new run posts its own.
// A cook that writes no plan gets no comment. Best effort: a plan that cannot be written is said in the log, and tried
// again at the next turn.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inert } from "./chef-approval.ts";
import { planComment, planIn } from "./shared/cook-plan.ts";
import type { Gh } from "./kitchen/github.ts";
import type { Run } from "./kitchen/runs.ts";

type Posted = { id: number; body: string };
type Block = { type?: string; text?: unknown };

// The text of the main agent's messages, in order, from a run's stream.
export function cookText(stream: string): string {
  const said: string[] = [];
  for (const line of existsSync(stream) ? readFileSync(stream, "utf8").split("\n") : []) {
    try {
      const event = JSON.parse(line) as { type?: string; parent_tool_use_id?: string | null; message?: { content?: unknown } };
      if (event.type !== "assistant" || (event.parent_tool_use_id ?? null) !== null || !Array.isArray(event.message?.content)) continue;
      for (const block of event.message.content as Block[]) if (block.type === "text" && typeof block.text === "string") said.push(block.text);
    } catch {}
  }
  return said.join("\n");
}

export function cookPlans({ gh, repo, mask, log }: { gh: Gh; repo: string; mask: (text: string) => string; log: (line: string) => void }) {
  return async (runs: readonly Run[]): Promise<void> => {
    for (const run of runs) {
      if (run.kind !== "cook" || run.issue === null) continue;
      const steps = planIn(cookText(join(run.dir, "stream.jsonl")));
      if (steps === null) continue;
      const file = join(run.dir, "plan.json");
      const posted = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Posted) : null;
      const body = inert(mask(planComment(steps)));
      if (posted?.body === body) continue;
      try {
        const answer = posted === null
          ? await gh(["api", "-X", "POST", `repos/${repo}/issues/${run.issue}/comments`, "-F", "body=@-"], body)
          : await gh(["api", "-X", "PATCH", `repos/${repo}/issues/comments/${posted.id}`, "-F", "body=@-"], body);
        writeFileSync(file, JSON.stringify({ id: (JSON.parse(answer) as { id: number }).id, body }));
      } catch (error) {
        // A comment someone deleted is posted again at the next turn.
        if (posted !== null && /\b404\b|Not Found/.test((error as Error).message)) writeFileSync(file, "null");
        log(`#${run.issue} its cook's plan was not written — ${(error as Error).message}`);
      }
    }
  };
}
