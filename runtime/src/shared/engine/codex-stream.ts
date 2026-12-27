export const toml = (value: unknown): string =>
  Array.isArray(value) ? `[${value.map(toml).join(", ")}]`
    : value !== null && typeof value === "object" ? `{ ${Object.entries(value).map(([key, one]) => `${JSON.stringify(key)} = ${toml(one)}`).join(", ")} }`
      : JSON.stringify(value);

type Event = { type?: unknown; thread_id?: unknown; message?: unknown; error?: { message?: unknown }; item?: { type?: unknown; text?: unknown } };

export function readTurn(output: string): { session?: string; reponse?: string; erreur?: string } {
  let session: string | undefined;
  let answer: string | undefined;
  let error: string | undefined;
  for (const line of output.split("\n")) {
    let event: Event;
    try { event = JSON.parse(line); } catch { continue; }
    if (typeof event !== "object" || event === null) continue;
    if (event.type === "thread.started" && typeof event.thread_id === "string") session = event.thread_id;
    if (event.type === "item.completed" && event.item?.type === "agent_message" && typeof event.item.text === "string") answer = event.item.text;
    if (event.type === "turn.failed" && typeof event.error?.message === "string") error = event.error.message;
    if (event.type === "error" && typeof event.message === "string") error = event.message;
  }
  return { ...(session === undefined ? {} : { session }), ...(error === undefined && answer !== undefined ? { reponse: answer } : {}), ...(error === undefined ? {} : { erreur: error }) };
}
