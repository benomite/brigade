import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { CLAUDE_SAFEGUARDS, CLAUDE_SHOWN } from "../../shared/index.ts";
import { argumentsClaude, cookEnvironment } from "./launch.ts";
import { holdToken } from "../../relay/index.ts";
import { claudeEnvironment, TOKEN_FILE_VARIABLE, TOKEN_VARIABLE } from "./token.ts";

type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number };
type Event = { type?: string; result?: string; usage?: Usage; rate_limit_info?: { status?: string; resetsAt?: number } };
const events = (stream: string): Event[] =>
  stream.split("\n").flatMap((line) => {
    try { return [JSON.parse(line) as Event]; } catch { return []; }
  });

export const claude: Engine = {
  ...CLAUDE_SHOWN,
  safeguards: CLAUDE_SAFEGUARDS,
  start(binary: string, request: StartRequest) {
    const base = { ...cookEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { CLAUDE_CODE_TMPDIR: request.privateTemp, TMPDIR: request.privateTemp }), ...request.relay };
    const wrapped = request.sandbox(binary, argumentsClaude(request.calibration, request.resume, [...DENIED_COMMANDS, ...(request.denied ?? [])], request.second), request.cwd, request.write, request.brigade);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env: claudeEnvironment(base, request.environment), secrets: {} };
  },
  readAnswers: (stream) => events(stream).flatMap((event) => (event.type === "result" && typeof event.result === "string" ? [event.result] : [])),
  readQuota: (stream) =>
    events(stream).reduce((total, event) => total + (event.type === "result" && event.usage !== undefined ? (event.usage.input_tokens ?? 0) + (event.usage.output_tokens ?? 0) + (event.usage.cache_creation_input_tokens ?? 0) : 0), 0),
  readQuotaEnd(stream) {
    for (const event of events(stream).reverse()) {
      const seconds = event.type === "rate_limit_event" && event.rate_limit_info?.status === "rejected" ? event.rate_limit_info.resetsAt : Number(/usage limit reached\|(\d+)/i.exec(event.result ?? "")?.[1]);
      if (typeof seconds === "number" && seconds > 0) return seconds * 1000;
    }
    return null;
  },
  retainCredential: (env) => holdToken(env[TOKEN_VARIABLE]),
  credentialVariable: TOKEN_FILE_VARIABLE,
  credentialFile: (env) => env[TOKEN_FILE_VARIABLE] || null,
};
