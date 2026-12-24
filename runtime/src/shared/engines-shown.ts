// What a screen needs of the engines: those that run.

// The one place an engine is named: the adapters take their id and name from here, the settings offer these and no other
// (runtime/test/engines-shown.test.ts keeps them equal to the runtime's `ENGINES`).
export const CLAUDE_SHOWN = { id: "claude-subscription", name: "Claude (subscription)" };
export const CLAUDE_API_SHOWN = { id: "claude-api-key", name: "Claude (API key)" };
export const CODEX_SHOWN = { id: "codex", name: "Codex" };
export const ENGINES_SHOWN = [CLAUDE_SHOWN, CLAUDE_API_SHOWN, CODEX_SHOWN];
