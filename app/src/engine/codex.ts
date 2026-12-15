// The engine seam of the app, Codex's side (docs/seams.md, "The app's side"): the counterpart of `claude.ts`, with the same gestures.
// It alone writes Codex's command line for the second, the setup session and the card conversations. (`runtime/test/engine-seam.test.ts`
// fails, naming the rule, when another file of the app starts Codex.) Codex has no system-prompt flag nor `--settings`: the role is
// `model_instructions_file`, the hooks a `-c hooks=…` override, and what it reads besides is switched off as the kitchen's agents do.
import { hooksOfCard, ROLE_OF_CARD } from "../second/card/launch.ts";
import { hooksOfParking } from "../second/hook-of-parking.ts";
import { ROLE_OF_SECOND, settingsOfSecond, type Hooks, type SettingsOfSecond } from "../second/launch.ts";
import { missingSafeguard } from "../../../runtime/src/shared/engine-safeguards.ts";
import { CODEX_SAFEGUARDS } from "../../../runtime/src/engine/codex/codex.ts";
import { TRUSTED_TEXT_ONLY } from "../../../runtime/src/engine/codex/launch.ts";

// Without its safeguards nothing is started: the engine that cannot supply one is refused, naming it (the runtime's check, the same one).
export function refusal(): string | null {
  return missingSafeguard({ name: "Codex", safeguards: CODEX_SAFEGUARDS });
}
function assertSafeguards(): void {
  const missing = refusal();
  if (missing !== null) throw new Error(missing);
}

// The program that starts the engine on this station.
export const engineBinary = (env: NodeJS.ProcessEnv = process.env): string => env.BRIGADE_CODEX_BIN || "codex";

// What the station's second runs: the engine's program with the arguments the second's tab built.
export const launchOfSecond = (folder: string, args: readonly string[]) => {
  assertSafeguards();
  return { command: engineBinary(), args: [...args], verbatim: false, folder, env: {} };
};

// How the engine's command is named when a note says the second took its thread back.
export const RESUMES = "codex resume --last";

// A JSON value as a TOML one, which is what `-c key=value` reads.
const toml = (value: unknown): string =>
  Array.isArray(value) ? `[${value.map(toml).join(", ")}]`
    : value !== null && typeof value === "object" ? `{ ${Object.entries(value).map(([key, one]) => `${JSON.stringify(key)} = ${toml(one)}`).join(", ")} }`
      : JSON.stringify(value);

// What Codex reads, besides its input, for a second: the trusted-text switches (the hooks stay on when the second has some), the role
// as its instructions and the hooks as an override.
const overrides = (role: string, hooks: Hooks | undefined): string[] => {
  const hasHooks = hooks !== undefined && Object.keys(hooks).length > 0;
  const at = TRUSTED_TEXT_ONLY.indexOf("features.codex_hooks=false");
  const kept = hasHooks ? [...TRUSTED_TEXT_ONLY.slice(0, at - 1), ...TRUSTED_TEXT_ONLY.slice(at + 1)] : TRUSTED_TEXT_ONLY;
  return [...kept, "-c", `model_instructions_file=${JSON.stringify(role)}`, ...(hasHooks ? ["-c", "features.codex_hooks=true", "-c", `hooks=${toml(hooks)}`] : [])];
};

// The second's arguments: `reprise` takes the folder's thread back (`resume --last`); the role is its instructions, its hooks the settings.
export function argumentsOfSecond(options: { reprise: boolean; reglages: SettingsOfSecond; role?: string }): string[] {
  assertSafeguards();
  return [...(options.reprise ? ["resume", "--last"] : []), ...overrides(options.role ?? ROLE_OF_SECOND, options.reglages.hooks)];
}

// A card's second: its role, and settings that carry its guard hook and what tells it its card; `others` are the project's second's hooks it keeps.
export function argumentsOfCard(options: { node: string; depot: string; numero: number; reprise: boolean; others?: readonly Hooks[]; script?: string; separateur?: string }): string[] {
  return argumentsOfSecond({ reprise: options.reprise, role: ROLE_OF_CARD, reglages: settingsOfSecond(hooksOfCard(options), ...(options.others ?? [])) });
}

// What is added to a tab's arguments to give it the settings (JSON, as the tab builds them) of its turns.
export const withSettings = (args: readonly string[], settings: string): string[] => {
  const hooks = (JSON.parse(settings) as SettingsOfSecond).hooks;
  return hooks === undefined ? [...args] : [...args, "-c", "features.codex_hooks=true", "-c", `hooks=${toml(hooks)}`];
};

// The setup session: a new conversation, the instructions as its own, and its first message.
export const argumentsOfSetup = (instructions: string, start: string): string[] => {
  assertSafeguards();
  return [...overrides(instructions, undefined), start];
};

// One headless turn of a card's second, in the project's folder: new, or resuming `session`. The second reads and writes its issue
// through `gh`, so its commands run (nobody is there to answer an approval); the card's guard hook still refuses all that leaves its card.
// `exec resume` takes no `--sandbox`: everything goes through `-c`.
export function argumentsOfTurn(card: { node: string; depot: string; numero: number }, message: string, session: string | undefined): string[] {
  const hooks = settingsOfSecond(hooksOfCard(card), hooksOfParking({ node: card.node, cible: { nom: card.depot, depot: card.depot } }));
  return [
    "exec", ...(session === undefined ? [] : ["resume", session]), "--json", "--skip-git-repo-check",
    "-c", 'sandbox_mode="workspace-write"', "-c", 'approval_policy="never"',
    ...overrides(ROLE_OF_CARD, hooks.hooks), message,
  ];
}

type Event = { type?: unknown; thread_id?: unknown; message?: unknown; error?: { message?: unknown }; item?: { type?: unknown; text?: unknown } };

// What a turn said: the session (thread) number and the answer — the last message of the agent — read from the JSON lines of the stream.
export function readTurn(output: string): { session?: string; reponse?: string; erreur?: string } {
  let session: string | undefined;
  let answer: string | undefined;
  let error: string | undefined;
  for (const line of output.split("\n")) {
    let event: Event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof event !== "object" || event === null) continue;
    if (event.type === "thread.started" && typeof event.thread_id === "string") session = event.thread_id;
    if (event.type === "item.completed" && event.item?.type === "agent_message" && typeof event.item.text === "string") answer = event.item.text;
    if (event.type === "turn.failed" && typeof event.error?.message === "string") error = event.error.message;
    if (event.type === "error" && typeof event.message === "string") error = event.message;
  }
  return { ...(session === undefined ? {} : { session }), ...(error === undefined && answer !== undefined ? { reponse: answer } : {}), ...(error === undefined ? {} : { erreur: error }) };
}
