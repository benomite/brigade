// The engine seam of the app (docs/seams.md, "The engine"): the one place of `app/src/` that knows Claude Code's command line and
// its program. A card conversation asks for a turn and reads its answer; it does not know the flags. (The runtime's seam is
// `runtime/src/engine/`; `runtime/test/engine-seam.test.ts` fails, naming the rule, when another file starts Claude.)
import { hooksOfCard, ROLE_OF_CARD } from "../second/card/launch.ts";
import { hooksOfParking } from "../second/hook-of-parking.ts";
import { ROLE_OF_SECOND, settingsOfSecond, type Hooks, type SettingsOfSecond } from "../second/launch.ts";
import { CLAUDE_SAFEGUARDS, missingSafeguard } from "../../../runtime/src/shared/engine-safeguards.ts";

// Without its safeguards nothing is started: the engine that cannot supply one is refused, naming it (the runtime's check, the same one).
export function refusal(): string | null {
  return missingSafeguard({ name: "Claude (subscription)", safeguards: CLAUDE_SAFEGUARDS });
}
function assertSafeguards(): void {
  const missing = refusal();
  if (missing !== null) throw new Error(missing);
}

// The program that starts the engine on this station.
export const engineBinary = (env: NodeJS.ProcessEnv = process.env): string => env.BRIGADE_CLAUDE_BIN || "claude";

// What the station's second runs: the engine's program with the arguments the second's tab built.
export const launchOfSecond = (folder: string, args: readonly string[]) => {
  assertSafeguards();
  return { command: engineBinary(), args: [...args], verbatim: false, folder, env: {} };
};

// How the engine's command is named when a note says the second took its thread back.
export const RESUMES = "claude --continue";

// The second's arguments: `resume` takes the thread of the folder back; the role goes into the system prompt, the settings (its hooks) on the line.
export function argumentsOfSecond(options: { reprise: boolean; reglages: SettingsOfSecond; role?: string }): string[] {
  assertSafeguards();
  return [...(options.reprise ? ["--continue"] : []), "--append-system-prompt-file", options.role ?? ROLE_OF_SECOND, "--settings", JSON.stringify(options.reglages)];
}

// A card's second: its role, and settings that carry its guard hook and what tells it its card; `others` are the project's second's hooks it keeps.
export function argumentsOfCard(options: { node: string; depot: string; numero: number; ticketStore?: "github" | "gitlab"; reprise: boolean; others?: readonly Hooks[]; script?: string; separateur?: string }): string[] {
  return argumentsOfSecond({ reprise: options.reprise, role: ROLE_OF_CARD, reglages: settingsOfSecond(hooksOfCard(options), ...(options.others ?? [])) });
}

// What is added to a tab's arguments to give it the settings of its turns.
export const withSettings = (args: readonly string[], settings: string): string[] => [...args, "--settings", settings];

// The setup session: a new conversation, the instructions added to its system prompt, and its first message.
export const argumentsOfSetup = (instructions: string, start: string): string[] => ["--append-system-prompt-file", instructions, start];

// One headless turn of a card's second, in the project's folder: new, or resuming `session`. Only Bash is allowed — in `-p` nothing
// can ask for permission, and the second reads and writes its issue through `gh`; the card's guard hook still refuses all that leaves its card.
export function argumentsOfTurn(card: { node: string; depot: string; numero: number; ticketStore?: "github" | "gitlab" }, message: string, session: string | undefined): string[] {
  return [
    ...argumentsOfCard({ node: card.node, depot: card.depot, numero: card.numero, ...(card.ticketStore === undefined ? {} : { ticketStore: card.ticketStore }), reprise: false, others: [hooksOfParking({ node: card.node, cible: { nom: card.depot, depot: card.depot, ...(card.ticketStore === undefined ? {} : { tickets: card.ticketStore }) } })] }),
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
