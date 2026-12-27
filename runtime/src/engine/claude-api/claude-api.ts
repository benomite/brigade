import { readFileSync } from "node:fs";
import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { CLAUDE_API_SHOWN, CLAUDE_SAFEGUARDS } from "../../shared/index.ts";
import { claude } from "../claude/claude.ts";
import { argumentsClaude, cookEnvironment } from "../claude/launch.ts";
import { holdToken } from "../../relay/index.ts";

export const API_KEY_FILE = "BRIGADE_ANTHROPIC_API_KEY_FILE";
const API_KEY_VARIABLE = "ANTHROPIC_API_KEY";

function readKey(file: string | undefined): string | null {
  if (!file) return null;
  try {
    const key = readFileSync(file, "utf8").trim() || null;
    holdToken(key ?? undefined);
    return key;
  } catch {
    return null;
  }
}

export const claudeApiKey: Engine = {
  ...claude,
  ...CLAUDE_API_SHOWN,
  safeguards: CLAUDE_SAFEGUARDS,
  start(binary: string, request: StartRequest) {
    const base = { ...cookEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { CLAUDE_CODE_TMPDIR: request.privateTemp, TMPDIR: request.privateTemp }), ...request.relay };
    const key = readKey(request.environment[API_KEY_FILE]);
    if (key === null) throw new Error(`engine Claude (API key) has no key: ${API_KEY_FILE} must name a readable file that holds an Anthropic API key`);
    const wrapped = request.sandbox(binary, argumentsClaude(request.calibration, request.resume, [...DENIED_COMMANDS, ...(request.denied ?? [])], request.second), request.cwd, request.write);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env: { ...base, [API_KEY_VARIABLE]: key }, secrets: {} };
  },
  retainCredential: (env) => {
    readKey(env[API_KEY_FILE]);
    holdToken(env[API_KEY_VARIABLE]);
  },
  credentialVariable: API_KEY_FILE,
  credentialFile: (env) => env[API_KEY_FILE] || null,
};
