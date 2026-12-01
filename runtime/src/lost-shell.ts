// A pass whose shell Claude Code lost (#5156): from its first "task output swap refused", no command of it ran again.
// It judged without running anything, so its answer is not used, even a `VERDICT: merge`: the review runs again and
// costs no try. Three such reviews in a row park the ticket `parked` for the supervisor, never for the chef. The count
// is kept in `lost-shell.json` in the project's state, so a restart keeps it.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export const REFUSAL = "task output swap refused";
export const LOST_MAX = 3;

type Block = { type?: string; id?: string; name?: string; tool_use_id?: string; content?: unknown };
const text = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((one: { text?: unknown }) => (typeof one?.text === "string" ? one.text : "")).join("") : "";

// The run's stream (`stream.jsonl`): its Bash results in order, a subagent's included. Lost when one was refused and
// none ran after it; a command refused for another reason, or a refusal the shell came back from, loses nothing.
export function shellLost(stream: string): boolean {
  const bash = new Set<string>();
  const refused: boolean[] = [];
  for (const line of existsSync(stream) ? readFileSync(stream, "utf8").split("\n") : []) {
    let content: Block[] = [];
    try {
      const event = JSON.parse(line) as { message?: { content?: unknown } };
      if (Array.isArray(event.message?.content)) content = event.message.content as Block[];
    } catch {}
    for (const block of content) {
      if (block.type === "tool_use" && block.name === "Bash" && block.id) bash.add(block.id);
      else if (block.type === "tool_result" && bash.has(block.tool_use_id ?? "")) refused.push(text(block.content).trimStart().startsWith(REFUSAL));
    }
  }
  const first = refused.indexOf(true);
  return first !== -1 && refused.slice(first).every(Boolean);
}

type Deps = { file: string; act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void };

export function lostShells({ file, act, log }: Deps) {
  const read = (): Record<string, number> => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  const keep = (issue: number, count: number) => {
    const { [issue]: _, ...others } = read();
    writeFileSync(file, JSON.stringify(count === 0 ? others : { ...others, [issue]: count }));
  };
  return {
    // The pass lost its shell: the ticket stays in the pass for another review, or is parked at the third in a row.
    async lost(issue: Issue): Promise<void> {
      const count = (read()[issue.number] ?? 0) + 1;
      if (count < LOST_MAX) {
        keep(issue.number, count);
        return log(`#${issue.number} reviewed again, no try counted — Claude Code refused every command of the pass (${count}/${LOST_MAX})`);
      }
      keep(issue.number, 0);
      await act.labels(issue.number, [LABELS.parked], [LABELS.inPass]);
      await act.comment(issue.number, `Parked for the supervisor: Claude Code refused every command of the pass ${LOST_MAX} reviews in a row ("${REFUSAL}"), so none of them could judge the pull request.`);
      log(`#${issue.number} parked for the supervisor — ${LOST_MAX} passes in a row could run no command`);
    },
    // A pass that could run its commands: the count starts again from zero.
    ran: (issue: number) => (read()[issue] === undefined ? undefined : keep(issue, 0)),
  };
}
