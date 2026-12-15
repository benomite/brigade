// The Claude adapter of the engine seam: the one place that knows Claude Code's command line, settings and token.
import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { argumentsClaude, cookEnvironment } from "./launch.ts";
import { retenirJeton } from "../../identifiants.ts";
import { environnementClaude, FICHIER_DU_JETON, VARIABLE_DU_JETON } from "./token.ts";

type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number };
type Event = { type?: string; result?: string; usage?: Usage };
// A line that is no JSON (the agent was cut while writing it) is skipped.
const events = (stream: string): Event[] =>
  stream.split("\n").flatMap((line) => {
    try { return [JSON.parse(line) as Event]; } catch { return []; }
  });

export const claude: Engine = {
  id: "claude-subscription",
  name: "Claude (subscription)",
  safeguards: {
    isolation: "launched inside the sandbox's enclosure; no account setting, plugin or memory is loaded",
    "network-filter": "its traffic goes through the project's relay variables",
    "trusted-text": "no setting source, no skill, no MCP server: only the input",
  },
  start(binary: string, request: StartRequest) {
    // No BRIGADE_ variable and no key reach the agent; its credential is read from its file at each launch.
    const base = { ...cookEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { CLAUDE_CODE_TMPDIR: request.privateTemp }), ...request.relay };
    const env = environnementClaude(base, request.environment);
    const args = argumentsClaude(request.calibration, request.resume, request.denied ?? DENIED_COMMANDS);
    const wrapped = request.sandbox(binary, args, request.cwd, request.write);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env, secrets: {} };
  },
  readAnswers: (stream) => events(stream).flatMap((event) => (event.type === "result" && typeof event.result === "string" ? [event.result] : [])),
  readQuota: (stream) =>
    events(stream).reduce((total, event) => total + (event.type === "result" && event.usage !== undefined ? (event.usage.input_tokens ?? 0) + (event.usage.output_tokens ?? 0) + (event.usage.cache_creation_input_tokens ?? 0) : 0), 0),
  retainCredential: (env) => retenirJeton(env[VARIABLE_DU_JETON]),
  credentialVariable: FICHIER_DU_JETON,
  credentialFile: (env) => env[FICHIER_DU_JETON] || null,
};
