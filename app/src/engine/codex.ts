// The engine seam of the app, Codex's side (docs/seams.md): the counterpart of `claude.ts`, with the same gestures. No system-prompt flag nor
// `--settings` here: the role is `model_instructions_file`, the hooks a `-c hooks=…` override, the rest of what Codex reads is switched off.
import { execFileSync } from "node:child_process";
import { hooksOfCard, ROLE_OF_CARD } from "../second/card/launch.ts";
import { ROLE_OF_SECOND, settingsOfSecond, type Hooks, type SettingsOfSecond } from "../second/launch.ts";
import { readTurn, toml } from "../../../runtime/src/shared/engine/codex-stream.ts";
export { readTurn };
import { TRUSTED_TEXT_ONLY } from "../../../runtime/src/shared/engine/codex-trusted.ts";
import { assertSafeguards as assertSafeguardsOf, CODEX_SAFEGUARDS } from "../../../runtime/src/shared/engine-safeguards.ts";
const assertSafeguards = (): void => assertSafeguardsOf("Codex", CODEX_SAFEGUARDS);
export const engineBinary = (env: NodeJS.ProcessEnv = process.env): string => env.BRIGADE_CODEX_BIN || "codex";
export const launchOfSecond = (folder: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env) => (assertSafeguards(), { command: engineBinary(env), args: [...args], verbatim: false, folder, env: {} });
// The output of `<binary> --version`, or null when it does not answer: what tells whether this computer's Codex is recent enough to supply the safeguards.
export const versionOf = (binary: string): string | null => {
  try { return execFileSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
};
export const RESUMES = "codex resume --last";
// What Codex reads besides its input: the trusted-text switches (hooks stay on when there are some), the role as instructions, the hooks.
const hooksOf = (hooks: unknown): string[] => ["-c", "features.codex_hooks=true", "-c", `hooks=${toml(hooks)}`];
const overrides = (role: string, hooks: Hooks | undefined): string[] => {
  const hooked = hooks !== undefined && Object.keys(hooks).length > 0;
  const at = TRUSTED_TEXT_ONLY.indexOf("features.codex_hooks=false");
  const kept = hooked ? [...TRUSTED_TEXT_ONLY.slice(0, at - 1), ...TRUSTED_TEXT_ONLY.slice(at + 1)] : TRUSTED_TEXT_ONLY;
  return [...kept, "-c", `model_instructions_file=${JSON.stringify(role)}`, ...(hooked ? hooksOf(hooks) : [])];
};
// The second's arguments: `reprise` takes the folder's thread back (`resume --last`).
export function argumentsOfSecond(options: { reprise: boolean; reglages: SettingsOfSecond; role?: string }): string[] {
  assertSafeguards();
  return [...(options.reprise ? ["resume", "--last"] : []), ...overrides(options.role ?? ROLE_OF_SECOND, options.reglages.hooks)];
}
// A card's second: its role, and settings that carry its guard hook; `others` are the project's second's hooks it keeps.
export function argumentsOfCard(options: { node: string; depot: string; numero: number; reprise: boolean; others?: readonly Hooks[]; script?: string; separateur?: string }): string[] {
  return argumentsOfSecond({ reprise: options.reprise, role: ROLE_OF_CARD, reglages: settingsOfSecond(hooksOfCard(options), ...(options.others ?? [])) });
}

export const withSettings = (args: readonly string[], settings: string): string[] => {
  const hooks = (JSON.parse(settings) as SettingsOfSecond).hooks;
  return hooks === undefined ? [...args] : [...args, ...hooksOf(hooks)];
};

export const argumentsOfSetup = (instructions: string, start: string): string[] => (assertSafeguards(), [...overrides(instructions, undefined), start]);
// A card turn on Codex is refused: headless it would run with `approval_policy="never"`, guarded only by a `-c hooks=…` that nothing has proved on a real `codex`.
export function argumentsOfTurn(_card: { node: string; depot: string; numero: number }, _message: string, _session: string | undefined): string[] {
  assertSafeguards();
  throw new Error("card conversations are not available on Codex yet: its guard against commands and edits outside the card is not established");
}
