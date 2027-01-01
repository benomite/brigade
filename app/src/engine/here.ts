import { readFileSync } from "node:fs";
import type { ActionOfPrerequisite, StateOfEngine } from "../vue/bridge.d.ts";
import { sessionOfClaude } from "../account/local-copy.ts";
import { prerequisiteOfCodex } from "../../../runtime/src/shared/engine/codex-session.ts";
import { CLAUDE_API_SHOWN, CLAUDE_SHOWN, CODEX_SHOWN, ENDPOINT_SHOWN, ENGINES_SHOWN } from "../../../runtime/src/shared/engines-shown.ts";
import { MINIMUM_VERSION } from "../../../runtime/src/shared/engine-safeguards.ts";
import { lacksOfEngine } from "../settings-of-the-station.ts";
import { engineBinary as codexBinary } from "./codex.ts";

export const PAGE_OF_CLAUDE = "https://docs.claude.com/en/docs/claude-code/setup";
const API_KEY_FILE = "BRIGADE_ANTHROPIC_API_KEY_FILE";
const GET_CLAUDE: ActionOfPrerequisite = { kind: "install", page: PAGE_OF_CLAUDE, label: "get Claude Code" };
const LOG_IN: ActionOfPrerequisite = { kind: "app", id: "claude-login", label: "Log in to Claude" };
const SET_THE_KEY: ActionOfPrerequisite = { kind: "words", words: `Put an Anthropic API key in a file only you can read, then open Brigade with ${API_KEY_FILE} naming that file.` };

export type OptionsOfEngines = { claude: string; env: NodeJS.ProcessEnv; endpointSaved: boolean; lacks: (id: string) => string | null; platform?: NodeJS.Platform };
type Reading = Omit<StateOfEngine, "id" | "name">;

const lacking = (why: string): Reading => ({ state: "unknown", action: { kind: "words", words: why } });

async function subscription({ claude, env }: OptionsOfEngines): Promise<Reading> {
  const session = await sessionOfClaude(claude, env);
  if (session === "connectee") return { state: "ready" };
  if (session === "introuvable") return { state: "missing", action: GET_CLAUDE };
  return { state: session === "absente" ? "signed-out" : "unknown", action: LOG_IN };
}

function keyIsReadable(file: string | undefined): boolean {
  try {
    return file !== undefined && file !== "" && readFileSync(file, "utf8").trim() !== "";
  } catch {
    return false;
  }
}

async function apiKey({ claude, env }: OptionsOfEngines): Promise<Reading> {
  if ((await sessionOfClaude(claude, env)) === "introuvable") return { state: "missing", action: GET_CLAUDE };
  return keyIsReadable(env[API_KEY_FILE]) ? { state: "ready" } : { state: "not-set", action: SET_THE_KEY };
}

async function codex({ env, lacks }: OptionsOfEngines): Promise<Reading> {
  const { state, action } = await prerequisiteOfCodex(env);
  const why = lacks(CODEX_SHOWN.id);
  if (state === "ready" && why !== null) return lacking(why);
  return { state, ...(action === undefined ? {} : { action }) };
}

async function endpoint({ env, lacks, endpointSaved }: OptionsOfEngines): Promise<Reading> {
  const cli = await prerequisiteOfCodex(env);
  if (cli.state === "missing") return { state: "missing", ...(cli.action === undefined ? {} : { action: cli.action }) };
  const why = lacks(ENDPOINT_SHOWN.id);
  if (why !== null) return lacking(why);
  return endpointSaved ? { state: "ready" } : { state: "not-set", action: { kind: "endpoint" } };
}

const READINGS: Record<string, (options: OptionsOfEngines) => Promise<Reading>> = {
  [CLAUDE_SHOWN.id]: subscription,
  [CLAUDE_API_SHOWN.id]: apiKey,
  [CODEX_SHOWN.id]: codex,
  [ENDPOINT_SHOWN.id]: endpoint,
};

export async function enginesHere(options: OptionsOfEngines): Promise<StateOfEngine[]> {
  const lacksOnThisPlatform = lacksOfEngine(codexBinary(options.env), options.platform ?? process.platform, () => MINIMUM_VERSION);
  const offered = ENGINES_SHOWN.filter((one) => lacksOnThisPlatform(one.id) === null);
  return Promise.all(offered.map(async (one) => ({ ...one, ...(await READINGS[one.id]!(options)) })));
}
