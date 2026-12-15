import { DENIED_COMMANDS } from "../engine.ts";

// What a cook's `codex` process is launched with: its arguments and its environment.

// The variables no launch inherits: the keys through which `codex` would bill an account the kitchen did not name.
export const KEY_VARIABLES = ["OPENAI_API_KEY", "CODEX_API_KEY"];

// A command Codex's execution policy refuses, as a `prefix_rule` of a `.rules` file (Starlark): the words of the command, forbidden.
const refused = (command: string) => {
  const words = command.split(/\s+/);
  return `prefix_rule(pattern=[${words.map((word) => JSON.stringify(word)).join(", ")}], decision="forbidden", justification="Brigade does this itself", match=[[${[...words, "x"].map((word) => JSON.stringify(word)).join(", ")}]])`;
};

// The `.rules` file of the agent's private `CODEX_HOME` (`<home>/rules/brigade.rules`, where Codex loads its rules from).
export const rulesFile = (denied: readonly string[] = DENIED_COMMANDS): string => denied.map(refused).join("\n") + "\n";

// What Codex reads besides its input, switched off (the account's own are out already: its `CODEX_HOME` is private and holds no
// config, memory or `AGENTS.md`): the repository's `AGENTS.md` (no byte of it is read), MCP servers, hooks, plugins, memories and
// history, and the skills (the repository's, the machine's, and the ones shipped with Codex).
export const TRUSTED_TEXT_ONLY: string[] = [
  "-c", "project_doc_max_bytes=0",
  "-c", "mcp_servers={}",
  "-c", "features.codex_hooks=false",
  "-c", "features.plugins=false",
  "-c", "features.memories=false",
  "-c", 'history.persistence="none"',
  "-c", "skills.bundled.enabled=false",
  "-c", "skills.include_instructions=false",
];

// There is no default calibration: whoever launches supplies the model and the effort. The `-` last: the instruction is read on the
// standard input, never on the command line (Linux caps one argument at 128 KiB: `E2BIG`). Brigade's own sandbox is the enclosure, so
// Codex's is open for a write and read-only otherwise; nobody is there to answer an approval.
export function argumentsCodex(calibration: { model: string; effort: string }, write: boolean, session?: string): string[] {
  return [
    "exec", ...(session === undefined ? [] : ["resume", session]), "--json", "--skip-git-repo-check",
    "--model", calibration.model, "-c", `model_reasoning_effort=${JSON.stringify(calibration.effort)}`,
    "--sandbox", write ? "danger-full-access" : "read-only",
    "-c", 'approval_policy="never"',
    ...TRUSTED_TEXT_ONLY,
    "-",
  ];
}

// A cook's environment: the runtime's, without its state and without a key of the account.
export function codexEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith("BRIGADE_") && !KEY_VARIABLES.includes(name)));
}
