import { readFileSync } from "node:fs";
import { format } from "node:util";
import { maskCredentials, holdToken } from "../../relay/index.ts";

export const TOKEN_FILE_VARIABLE = "BRIGADE_CLAUDE_TOKEN_FILE";
export const TOKEN_VARIABLE = "CLAUDE_CODE_OAUTH_TOKEN";
export const creationFileOf = (token: string) => `${token}.cree`;

function read(file: string): string | null {
  try {
    const token = readFileSync(file, "utf8").trim() || null;
    if (token !== null) holdToken(token);
    return token;
  } catch {
    return null;
  }
}

export function claudeEnvironment(base: NodeJS.ProcessEnv, env: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const { [TOKEN_VARIABLE]: ecarte, ...without } = base;
  holdToken(ecarte);
  holdToken(env[TOKEN_VARIABLE]);
  const file = env[TOKEN_FILE_VARIABLE];
  const token = file ? read(file) : null;
  return token === null ? without : { ...without, [TOKEN_VARIABLE]: token };
}

export function maskConsole(output: Pick<Console, "log" | "info" | "warn" | "error"> = console): void {
  for (const method of ["log", "info", "warn", "error"] as const) {
    const write = output[method].bind(output);
    output[method] = (...values: unknown[]) => write("%s", maskCredentials(format(...values)).texte);
  }
}
