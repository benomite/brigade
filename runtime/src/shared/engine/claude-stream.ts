// What the app's Claude seam (`app/src/engine/claude.ts`) reads of a headless turn: the JSON lines of its stream.

// What a turn said: the session number and the answer, read from the JSON lines of the stream.
export function readTurn(output: string): { session?: string; reponse?: string; erreur?: string } {
  let session: string | undefined;
  let answer: string | undefined;
  let error: string | undefined;
  for (const line of output.split("\n")) {
    let event: { type?: unknown; session_id?: unknown; result?: unknown; is_error?: unknown };
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof event !== "object" || event === null) continue;
    if (typeof event.session_id === "string") session = event.session_id;
    if (event.type === "result" && typeof event.result === "string") {
      if (event.is_error === true) error = event.result;
      else answer = event.result;
    }
  }
  return { ...(session === undefined ? {} : { session }), ...(answer === undefined ? {} : { reponse: answer }), ...(error === undefined ? {} : { erreur: error }) };
}
