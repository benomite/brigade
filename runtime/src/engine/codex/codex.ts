// The Codex adapter of the engine seam: the one place that knows the Codex CLI's command line, stream and credential.
import { readFileSync } from "node:fs";
import { execFileSync } from "../../shared/sans-invite.ts";
import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { CODEX_SHOWN } from "../../shared/engines-shown.ts";
import { CODEX_SAFEGUARDS, codexSafeguards, type CodexStation } from "../../shared/engine-safeguards.ts";
import { argumentsCodex, codexEnvironment } from "./launch.ts";
import { CREDENTIAL_FILE, retain, withCredential } from "./credential.ts";

type Event = { type?: string; message?: string; error?: { message?: string }; item?: { type?: string; text?: string }; usage?: { input_tokens?: number; output_tokens?: number } };
// A line that is no JSON (the agent was cut while writing it) is skipped.
const events = (stream: string): Event[] =>
  stream.split("\n").flatMap((line) => {
    try { return [JSON.parse(line) as Event]; } catch { return []; }
  });

const UNITS: Record<string, number> = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5 };
// The end of the quota, as the message says it: "try again at Dec 16th, 2026 3:04 AM", or "try again in 3 hours 20 minutes".
export function endOfQuota(message: string, now: number): number | null {
  if (!/usage limit|quota|rate limit/i.test(message)) return null;
  const at = /try again at ([^.]+?)\.?$/im.exec(message)?.[1];
  const date = at === undefined ? NaN : Date.parse(at.replace(/(\d)(?:st|nd|rd|th)\b/, "$1"));
  if (!Number.isNaN(date)) return date;
  const waits = [...message.matchAll(/(\d+)\s*(second|minute|hour|day)s?/gi)];
  return waits.length === 0 ? null : now + waits.reduce((sum, one) => sum + Number(one[1]) * (UNITS[one[2]!.toLowerCase()] ?? 0), 0);
}

// The output of `<binary> --version`, or null when the binary does not answer.
export const versionOf = (binary: string): string | null => {
  try { return execFileSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
};

// Codex as this station can run it: a safeguard its setup cannot supply is absent, and `missingSafeguard` then names it.
export const codexFor = (station: CodexStation): Engine => ({ ...codex, safeguards: codexSafeguards(station) });

export const codex: Engine = {
  ...CODEX_SHOWN,
  safeguards: CODEX_SAFEGUARDS,
  start(binary: string, request: StartRequest) {
    const base = { ...codexEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { TMPDIR: request.privateTemp }), ...request.relay };
    // The denied commands live in a `.rules` file of a private `CODEX_HOME`: without a private root there is nowhere to put them.
    if (request.privateTemp === undefined) throw new Error("Codex needs a private temporary root for its denied commands");
    const wrapped = request.sandbox(binary, argumentsCodex(request.calibration, request.write, request.resume), request.cwd, request.write);
    // Codex has no hooks here: the second's role leads its input, and what its hooks would tell it is not told.
    const input = request.second === undefined ? request.input : `${readFileSync(request.second.role, "utf8")}\n\n${request.input}`;
    return { command: wrapped.commande, args: wrapped.args, input, cwd: request.cwd, env: withCredential(base, request.environment, request.privateTemp, [...DENIED_COMMANDS, ...(request.denied ?? [])]), secrets: {} };
  },
  // The last message of each turn (a turn ends with `turn.completed`; one cut short still gives its last message).
  readAnswers(stream) {
    const answers: string[] = [];
    let last: string | null = null;
    for (const event of events(stream)) {
      if (event.type === "item.completed" && event.item?.type === "agent_message" && typeof event.item.text === "string") last = event.item.text;
      else if (event.type === "turn.completed" && last !== null) { answers.push(last); last = null; }
    }
    return last === null ? answers : [...answers, last];
  },
  readQuota: (stream) => events(stream).reduce((total, event) => total + (event.type === "turn.completed" && event.usage !== undefined ? (event.usage.input_tokens ?? 0) + (event.usage.output_tokens ?? 0) : 0), 0),
  readQuotaEnd(stream, now = Date.now()) {
    for (const event of events(stream).reverse()) {
      const message = event.type === "error" ? event.message : event.type === "turn.failed" ? event.error?.message : undefined;
      const end = message === undefined ? null : endOfQuota(message, now);
      if (end !== null) return end;
    }
    return null;
  },
  retainCredential: retain,
  credentialVariable: CREDENTIAL_FILE,
  credentialFile: (env) => env[CREDENTIAL_FILE] || null,
};
