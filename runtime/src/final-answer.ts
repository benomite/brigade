// The text an agent really ended on, read from its stream (#5003). `claude -p` answers once per turn, and a background
// command that ends after the final answer starts one more turn: its answer reacts to the notification and must never
// replace the report. What decides is what the stream says started each turn, never the wording of the answers.
// `late`: the answer to a notification that came after the real final answer, "" if none (the fault of #4960, which an older kitchen delivered as the report).
export type Answer = { text: string; unsure: boolean; late: string; session?: string };
type Event = { type?: string; subtype?: string; result?: string; session_id?: string; origin?: { kind?: string }; message?: { content?: unknown } };
type Block = { type?: string; name?: string; input?: { command?: unknown } };
// A line or block the kitchen reads from an answer: VERDICT:, DEPENDS:, PARK:, DONE: or the JSON of the manager and the supervisor.
const READ_BY_KITCHEN = /^(VERDICT|DEPENDS|PARK|DONE):|```json\s*\n/m;
const WRITES = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
// A command that commits, edits in place or redirects into a file changes the work.
const WRITING_COMMAND = /\bgit\b.*\bcommit\b|\bsed\b.*\s-i|\btee\b|(^|[^0-9&>])>{1,2}\s*[^&\s]/;
const blocksOf = (event: Event): Block[] => (Array.isArray(event.message?.content) ? (event.message.content as Block[]) : []);
// How a turn began: `notification` (a background task ended), `own` (the agent's own prompt), or `unknown`.
function startOf(turn: Event[]): "notification" | "own" | "unknown" {
  for (const event of turn) {
    if (event.type === "assistant") break;
    if (event.type === "system" && event.subtype === "task_notification") return "notification";
    if (event.type === "user" && !blocksOf(event).some((block) => block.type === "tool_result")) {
      if (event.origin?.kind === "task-notification") return "notification";
      if (event.origin?.kind === "human") return "own";
    }
  }
  return "unknown";
}
const tools = (turn: Event[]) => turn.filter((event) => event.type === "assistant").flatMap(blocksOf).filter((block) => block.type === "tool_use");
const worked = (turn: Event[]) => tools(turn).some((block) => WRITES.has(block.name ?? "") || (block.name === "Bash" && typeof block.input?.command === "string" && WRITING_COMMAND.test(block.input.command)));
export function finalAnswer(stream: string): Answer {
  const answer: Answer = { text: "", unsure: false, late: "" };
  let turn: Event[] = [];
  let first = true;
  for (const line of stream.split("\n")) {
    let event: Event;
    // A line that is no JSON (the agent was cut while writing it) is skipped.
    try { event = JSON.parse(line) as Event; } catch { continue; }
    if (event === null || typeof event !== "object") continue;
    if (typeof event.session_id === "string") answer.session = event.session_id;
    if (event.type !== "result" || typeof event.result !== "string") { turn.push(event); continue; }
    const started = first ? "own" : startOf(turn);
    const counts = started === "own" || (started === "notification" && (worked(turn) || READ_BY_KITCHEN.test(event.result)));
    // A notification turn that only looked (read an output, ran a check) may be a late final answer: the agent is asked.
    const looked = started === "notification" && !counts && tools(turn).length > 0;
    if (counts) { answer.text = event.result; answer.unsure = false; answer.late = ""; }
    else if (started === "notification") answer.late = event.result;
    if (!counts && (started === "unknown" || looked)) answer.unsure = true;
    first = false;
    turn = [];
  }
  return answer;
}
