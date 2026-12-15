// The engine seam of the app (docs/seams.md, "The engine"): the one place of `app/src/` that knows Claude Code's command line and
// its program. A card conversation asks for a turn and reads its answer; it does not know the flags. (The runtime's seam is
// `runtime/src/engine/`; `runtime/test/engine-seam.test.ts` fails, naming the rule, when another file starts Claude.)
import { argumentsOfCard } from "../second/card/launch.ts";
import { hooksOfParking } from "../second/hook-of-parking.ts";

// The program that starts the engine on this station.
export const engineBinary = (env: NodeJS.ProcessEnv = process.env): string => env.BRIGADE_CLAUDE_BIN || "claude";

// What the station's second runs: the engine's program with the arguments the second's tab built.
export const launchOfSecond = (folder: string, args: readonly string[]) => ({ command: engineBinary(), args: [...args], verbatim: false, folder, env: {} });

// One headless turn of a card's second, in the project's folder: new, or resuming `session`. Only Bash is allowed — in `-p` nothing
// can ask for permission, and the second reads and writes its issue through `gh`; the card's guard hook still refuses all that leaves its card.
export function argumentsOfTurn(card: { node: string; depot: string; numero: number }, message: string, session: string | undefined): string[] {
  return [
    ...argumentsOfCard({ node: card.node, depot: card.depot, numero: card.numero, reprise: false, others: [hooksOfParking({ node: card.node, cible: { nom: card.depot, depot: card.depot } })] }),
    "--allowedTools", "Bash", "-p", message, "--output-format", "stream-json", "--verbose", ...(session === undefined ? [] : ["--resume", session]),
  ];
}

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
