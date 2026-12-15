import { DENIED_COMMANDS } from "../engine.ts";

// What a cook's `codex` process is launched with: its arguments and its environment.

// The variables no launch inherits: the keys through which `codex` would bill an account the kitchen did not name.
export const KEY_VARIABLES = ["OPENAI_API_KEY", "CODEX_API_KEY"];

// A command Codex's execution policy refuses (`prefix_rules`, as a TOML value): the words of the command, forbidden.
const refused = (command: string) => `{pattern=[${command.split(/\s+/).map((word) => JSON.stringify(word)).join(",")}],decision="forbidden"}`;

// There is no default calibration: whoever launches supplies the model and the effort. The `-` last: the instruction is read on the
// standard input, never on the command line (Linux caps one argument at 128 KiB: `E2BIG`). Brigade's own sandbox is the enclosure, so
// Codex's is open for a write and read-only otherwise; nobody is there to answer an approval.
export function argumentsCodex(calibration: { model: string; effort: string }, write: boolean, session?: string, denied: readonly string[] = DENIED_COMMANDS): string[] {
  return [
    "exec", ...(session === undefined ? [] : ["resume", session]), "--json", "--skip-git-repo-check",
    "--model", calibration.model, "-c", `model_reasoning_effort=${JSON.stringify(calibration.effort)}`,
    "--sandbox", write ? "danger-full-access" : "read-only",
    "-c", 'approval_policy="never"',
    "-c", `rules.prefix_rules=[${denied.map(refused).join(",")}]`,
    "-",
  ];
}

// A cook's environment: the runtime's, without its state and without a key of the account.
export function codexEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith("BRIGADE_") && !KEY_VARIABLES.includes(name)));
}
