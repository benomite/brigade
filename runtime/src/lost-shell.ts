// A pass whose shell Claude Code lost: from its first "task output swap refused", no command of it ran again. It judged
// without running anything, so its answer is not used, even a `VERDICT: merge`: the review runs again, no try counted.
// Three in a row park the ticket for the supervisor, never the chef. The count is kept in `lost-shell.json` in the state.
import { writeFileSync } from "node:fs";
import { readJson, readText } from "./read-json.ts";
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
  for (const line of readText(stream).split("\n")) {
    let content: unknown;
    try {
      content = (JSON.parse(line) as { message?: { content?: unknown } }).message?.content;
    } catch {}
    for (const block of Array.isArray(content) ? (content as Block[]) : []) {
      if (block.type === "tool_use" && block.name === "Bash" && block.id) bash.add(block.id);
      else if (block.type === "tool_result" && bash.has(block.tool_use_id ?? "")) refused.push(text(block.content).trimStart().startsWith(REFUSAL));
    }
  }
  const first = refused.indexOf(true);
  return first !== -1 && refused.slice(first).every(Boolean);
}
// The conversation of the run, to resume (Claude Code writes its id on each event), or undefined.
export const sessionOf = (stream: string): string | undefined => /"session_id":"([\w-]+)"/.exec(readText(stream))?.[1];

export type Deps = { file: string; act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void };

export function lostShells({ file, act, log }: Deps) {
  const read = (): Record<string, number> => readJson(file, {});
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
    // The cook lost its shell, so what it says is not used. True: its cook starts again in place, no try counted (a new
    // launch has a new root), and the ticket says it at the first of a row; false at the third in a row, the ticket parked (#5563, #6132).
    async lostCook(issue: Issue): Promise<boolean> {
      const key = -issue.number, count = (read()[key] ?? 0) + 1;
      if (count < LOST_MAX) {
        if (count === 1) await act.comment(issue.number, `Claude Code refused every command of its cook ("${REFUSAL}"): its cook starts again in place, in its own folder and conversation, so its work is kept; no try counted.`);
        keep(key, count);
        log(`#${issue.number} its cook starts again in place, no try counted — Claude Code refused every command of its cook (${count}/${LOST_MAX})`);
        return true;
      }
      keep(key, 0);
      await act.labels(issue.number, [LABELS.parked], [LABELS.taken]);
      await act.comment(issue.number, `Parked for the supervisor: Claude Code refused every command of its cook ${LOST_MAX} times in a row ("${REFUSAL}"), so none could run its tests or commit.`);
      log(`#${issue.number} parked for the supervisor — ${LOST_MAX} cooks in a row could run no command`);
      return false;
    },
    // A cook that could run its commands: the count starts again from zero.
    cookRan: (issue: number) => (read()[-issue] === undefined ? undefined : keep(-issue, 0)),
  };
}
