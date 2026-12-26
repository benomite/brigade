// The Claude adapter that bills an Anthropic API key instead of the subscription (#5859): the same Claude Code command line and
// safeguards as `claude/` (it reuses `argumentsClaude` and `cookEnvironment`), another credential. The key lives in one file that
// only the service account reads, named by BRIGADE_ANTHROPIC_API_KEY_FILE and read again at each launch; it reaches the agent
// through its environment (never a command line), is masked wherever it would appear, and the sandbox hides its file.
import { readFileSync } from "node:fs";
import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { CLAUDE_API_SHOWN } from "../../shared/engines-shown.ts";
import { CLAUDE_SAFEGUARDS } from "../../shared/engine-safeguards.ts";
import { claude } from "../claude/claude.ts";
import { argumentsClaude, cookEnvironment } from "../claude/launch.ts";
import { retenirJeton } from "../../identifiants.ts";

export const API_KEY_FILE = "BRIGADE_ANTHROPIC_API_KEY_FILE";
const API_KEY_VARIABLE = "ANTHROPIC_API_KEY";

// The key in its file, retained for masking; null when there is none readable.
function readKey(file: string | undefined): string | null {
  if (!file) return null;
  try {
    const key = readFileSync(file, "utf8").trim() || null;
    retenirJeton(key ?? undefined);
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
    // `cookEnvironment` drops every Anthropic credential, the subscription token included: only the key of the file comes back.
    const base = { ...cookEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { CLAUDE_CODE_TMPDIR: request.privateTemp, TMPDIR: request.privateTemp }), ...request.relay };
    const key = readKey(request.environment[API_KEY_FILE]);
    if (key === null) throw new Error(`engine Claude (API key) has no key: ${API_KEY_FILE} must name a readable file that holds an Anthropic API key`);
    const wrapped = request.sandbox(binary, argumentsClaude(request.calibration, request.resume, [...DENIED_COMMANDS, ...(request.denied ?? [])], request.second), request.cwd, request.write);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env: { ...base, [API_KEY_VARIABLE]: key }, secrets: {} };
  },
  retainCredential: (env) => {
    readKey(env[API_KEY_FILE]);
    retenirJeton(env[API_KEY_VARIABLE]);
  },
  credentialVariable: API_KEY_FILE,
  credentialFile: (env) => env[API_KEY_FILE] || null,
};
