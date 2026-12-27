import { DENIED_COMMANDS } from "../engine.ts";

const forbidden = (commands: readonly string[]) => commands.map((command) => `Bash(${command}:*)`);

const TOKEN_VARIABLES = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];

export const SETTING_SOURCES: string[] = [];

export function argumentsClaude(calibration: { model: string; effort: string }, session?: string, denied: readonly string[] = DENIED_COMMANDS, second?: { role: string; settings: object }): string[] {
  return [
    "-p", "--output-format", "stream-json", "--verbose", "--model", calibration.model, "--effort", calibration.effort,
    "--permission-mode", "bypassPermissions",
    "--setting-sources", SETTING_SOURCES.join(","),
    "--disable-slash-commands",
    "--strict-mcp-config",
    ...(session === undefined ? [] : ["--resume", session, "--fork-session"]),
    ...(second === undefined ? [] : ["--append-system-prompt-file", second.role, "--settings", JSON.stringify(second.settings)]),
    "--disallowedTools",
    ...forbidden(denied),
  ];
}

export function cookEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith("BRIGADE_") && !TOKEN_VARIABLES.includes(name));
  return { ...Object.fromEntries(kept), CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
}
