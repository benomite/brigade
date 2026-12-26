// The Claude adapter of the engine seam: the one place that knows Claude Code's command line, settings and token.
import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { CLAUDE_SAFEGUARDS } from "../../shared/engine-safeguards.ts";
import { CLAUDE_SHOWN } from "../../shared/engines-shown.ts";
import { argumentsClaude, cookEnvironment } from "./launch.ts";
import { retenirJeton } from "../../identifiants.ts";
import { environnementClaude, FICHIER_DU_JETON, VARIABLE_DU_JETON } from "./token.ts";

type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number };
type Event = { type?: string; result?: string; usage?: Usage; rate_limit_info?: { status?: string; resetsAt?: number } };
// A line that is no JSON (the agent was cut while writing it) is skipped.
const events = (stream: string): Event[] =>
  stream.split("\n").flatMap((line) => {
    try { return [JSON.parse(line) as Event]; } catch { return []; }
  });

export const claude: Engine = {
  ...CLAUDE_SHOWN,
  safeguards: CLAUDE_SAFEGUARDS,
  start(binary: string, request: StartRequest) {
    // No BRIGADE_ variable and no key reach the agent; its credential is read from its file at each launch.
    const base = { ...cookEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { CLAUDE_CODE_TMPDIR: request.privateTemp, TMPDIR: request.privateTemp }), ...request.relay };
    const wrapped = request.sandbox(binary, argumentsClaude(request.calibration, request.resume, [...DENIED_COMMANDS, ...(request.denied ?? [])], request.second), request.cwd, request.write, request.brigade);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env: environnementClaude(base, request.environment), secrets: {} };
  },
  readAnswers: (stream) => events(stream).flatMap((event) => (event.type === "result" && typeof event.result === "string" ? [event.result] : [])),
  readQuota: (stream) =>
    events(stream).reduce((total, event) => total + (event.type === "result" && event.usage !== undefined ? (event.usage.input_tokens ?? 0) + (event.usage.output_tokens ?? 0) + (event.usage.cache_creation_input_tokens ?? 0) : 0), 0),
  // A rejected `rate_limit_event` (seconds), or the result "Claude AI usage limit reached|<seconds>".
  readQuotaEnd(stream) {
    for (const event of events(stream).reverse()) {
      const seconds = event.type === "rate_limit_event" && event.rate_limit_info?.status === "rejected" ? event.rate_limit_info.resetsAt : Number(/usage limit reached\|(\d+)/i.exec(event.result ?? "")?.[1]);
      if (typeof seconds === "number" && seconds > 0) return seconds * 1000;
    }
    return null;
  },
  retainCredential: (env) => retenirJeton(env[VARIABLE_DU_JETON]),
  credentialVariable: FICHIER_DU_JETON,
  credentialFile: (env) => env[FICHIER_DU_JETON] || null,
};
