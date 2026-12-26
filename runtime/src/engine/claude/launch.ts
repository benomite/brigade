import { DENIED_COMMANDS } from "../engine.ts";

// What a cook's `claude` process is launched with: its arguments and its environment.

// What a cook must not do itself: only the pass merges, and the station pushes. A good-faith guard, not a fence — the fence is
// that it gets no GitHub token and branch protection lets only the pass's identity merge. `git merge` is not listed: a cook
// merges the base into its branch before its final gates, and a local merge touches no base — only a push would.
const forbidden = (commands: readonly string[]) => commands.map((command) => `Bash(${command}:*)`);

// The variables no launch inherits: the ones through which `claude` would bill the kitchen by token, outside the Max plan,
// and the Max connection's token, which only `token.ts` hands back, and only to `claude`.
const TOKEN_VARIABLES = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];

// The settings sources a cook loads, among `user`, `project` and `local`: none. Without the list `claude` loads them all,
// and the cook inherits the service account's plugins, skills and hooks; `project` stays out too, since the served
// repository's settings can enable an installed plugin and carry hooks.
export const SETTING_SOURCES: string[] = [];

// There is no default calibration: whoever launches supplies the model and the effort. `--disallowedTools` comes last, it
// swallows everything after it. The instruction goes in the cook's input, never on its command line (Linux caps one
// argument at 128 KiB: `E2BIG`).
export function argumentsClaude(calibration: { model: string; effort: string }, session?: string, denied: readonly string[] = DENIED_COMMANDS, second?: { role: string; settings: object }): string[] {
  return [
    "-p", "--output-format", "stream-json", "--verbose", "--model", calibration.model, "--effort", calibration.effort,
    // Nobody is there to answer a permission request.
    "--permission-mode", "bypassPermissions",
    // An empty list is still passed: it is what cuts the sources.
    "--setting-sources", SETTING_SOURCES.join(","),
    // What the sources do not hold: the skills shipped with the binary or in the account's directory, and the MCP servers
    // (the claude.ai account's too, which follow the Max connection).
    "--disable-slash-commands",
    "--strict-mcp-config",
    ...(session === undefined ? [] : ["--resume", session, "--fork-session"]),
    // The second's role is read from its file, and its hooks are given on the line: nothing is written in the project's `.claude/`.
    ...(second === undefined ? [] : ["--append-system-prompt-file", second.role, "--settings", JSON.stringify(second.settings)]),
    "--disallowedTools",
    ...forbidden(denied),
  ];
}

// A cook's environment: the runtime's, without its state (a cook working on brigade would otherwise start a runtime on the
// journal that runs it) and without anything that diverts `claude` from the Max connection. Automatic memory is off: it
// lives under the account, and a cook would read what another left there.
export function cookEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith("BRIGADE_") && !TOKEN_VARIABLES.includes(name));
  return { ...Object.fromEntries(kept), CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
}
