// The Codex adapter of the engine seam: the one place that knows the Codex CLI's command line, stream and credential.
import { execFileSync } from "../../sans-invite.ts";
import { DENIED_COMMANDS, type Engine, type Safeguard, type StartRequest } from "../engine.ts";
import { CODEX_SHOWN } from "../../shared/engines-shown.ts";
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

// How the Codex adapter supplies each safeguard.
export const CODEX_SAFEGUARDS: Partial<Record<Safeguard, string>> = {
  isolation: "launched inside the sandbox it is handed; its CODEX_HOME is a private folder of the agent's own, so no account setting, login or memory of the machine is loaded",
  "network-filter": "its traffic goes through the project's relay variables; no key of another account reaches it",
  "trusted-text": "no AGENTS.md, MCP server, hook, plugin, memory or skill (the repository's, the machine's, the ones shipped with Codex) is read: only the input",
};

// The oldest Codex CLI that reads what the adapter writes (`.rules` files, `-c` overrides of what it reads).
export const MINIMUM_VERSION = "0.46.0";
const atLeast = (version: string, minimum: string): boolean => {
  const [a, b] = [version, minimum].map((one) => one.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((a![i] ?? 0) !== (b![i] ?? 0)) return (a![i] ?? 0) > (b![i] ?? 0);
  return true;
};

// What a station's Codex setup is: the output of `codex --version` (null: it did not answer), the platform, and whether a sandbox can be entered.
export type CodexStation = { version: string | null; platform: NodeJS.Platform; enclosure: boolean };

// The output of `<binary> --version`, or null when the binary does not answer.
export const versionOf = (binary: string): string | null => {
  try { return execFileSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
};

// Codex as this station can run it: a safeguard its setup cannot supply is absent, and `missingSafeguard` then names it.
// An unreadable or old CLI cannot be told what not to read (trusted-text) nor be trusted to honour its rules and proxy (network-filter);
// no sandbox to enter (none handed, or macOS, where Codex's own Seatbelt profile is not written) leaves isolation out.
export function codexFor(station: CodexStation): Engine {
  const version = station.version === null ? undefined : /\d+\.\d+\.\d+/.exec(station.version)?.[0];
  const current = version !== undefined && atLeast(version, MINIMUM_VERSION);
  const lacks: Safeguard[] = [
    ...(station.enclosure && station.platform !== "darwin" ? [] : ["isolation" as const]),
    ...(current ? [] : (["network-filter", "trusted-text"] as const)),
  ];
  return { ...codex, safeguards: Object.fromEntries(Object.entries(CODEX_SAFEGUARDS).filter(([name]) => !lacks.includes(name as Safeguard))) };
}

export const codex: Engine = {
  ...CODEX_SHOWN,
  safeguards: CODEX_SAFEGUARDS,
  start(binary: string, request: StartRequest) {
    const base = { ...codexEnvironment(request.environment), ...(request.privateTemp === undefined ? {} : { TMPDIR: request.privateTemp }), ...request.relay };
    // The denied commands live in a `.rules` file of a private `CODEX_HOME`: without a private root there is nowhere to put them.
    if (request.privateTemp === undefined) throw new Error("Codex needs a private temporary root for its denied commands");
    const wrapped = request.sandbox(binary, argumentsCodex(request.calibration, request.write, request.resume), request.cwd, request.write);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env: withCredential(base, request.environment, request.privateTemp, request.denied ?? DENIED_COMMANDS), secrets: {} };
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
