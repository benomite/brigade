// The engine seam (docs/seams.md): the LLM that runs the agents, in Brigade's words. The kitchen starts an agent, reads its answer
// and its quota, and asks nothing else of it; only an adapter (`claude/`, `codex/`) knows its command line, settings and token
// (`runtime/test/engine-seam.test.ts` fails, naming the rule, when another file does).
import type { Launch } from "../kitchen/runs.ts";
import { missingSafeguard, type Safeguard } from "../shared/engine-safeguards.ts";

export { SAFEGUARDS, missingSafeguard, type Safeguard } from "../shared/engine-safeguards.ts";

export type Role = "cook" | "pass" | "manager" | "supervisor" | "closer" | "second" | "conversation";
// What an agent may never run, whatever the engine and the code host, in Brigade's words (the adapter renders its own syntax); the code
// host's own merge commands come from its adapter (`code-host/denied.ts`) through `denied`.
export const DENIED_COMMANDS: readonly string[] = ["git push"];

// What the kitchen hands the engine to start one agent.
export type StartRequest = {
  role: Role;
  calibration: { model: string; effort: string };
  // Goes to the agent's input, never on a command line.
  input: string;
  cwd: string;
  // False: a read-only launch.
  write: boolean;
  // The ticket authorizes the project's own `.claude/brigade/` files: the cook writes them.
  brigade?: boolean;
  // The station's environment, without a GitHub token; the engine adds its own credential and drops what is not the agent's.
  environment: NodeJS.ProcessEnv;
  // The variables that send the agent through its project's network gate.
  relay: Record<string, string>;
  // Wraps the engine's command into the agent's enclosure.
  sandbox: (command: string, args: string[], cwd: string, write: boolean, brigade?: boolean) => { commande: string; args: string[] };
  // The agent's own temporary root, its TMPDIR, where the engine keeps its working files: its relay removes it when the agent is dead (#6145).
  privateTemp?: string;
  // An earlier conversation to continue, forked.
  resume?: string;
  // The second's turn: its role (a file, added to the system prompt) and its hooks (`second/launch.ts`), the same as on the computer.
  second?: { role: string; settings: { hooks?: Record<string, unknown[]> } };
  // The code host's own merge commands, denied on top of `DENIED_COMMANDS`.
  denied?: readonly string[];
};

export interface Engine {
  id: string;
  name: string;
  // How the adapter supplies each safeguard; one it does not supply is absent.
  safeguards: Partial<Record<Safeguard, string>>;
  start(binary: string, request: StartRequest): Launch;
  // The text of each turn of an agent's stream, oldest first.
  readAnswers(stream: string): string[];
  // The tokens a stream spent.
  readQuota(stream: string): number;
  // When the quota the stream says used up ends (ms since the epoch), or null: the stream does not say it, or not when.
  readQuotaEnd(stream: string, now?: number): number | null;
  // The credential's file, named by the variable of the station's environment: the sandbox hides it, its value is masked.
  credentialVariable: string;
  credentialFile(env: Record<string, string | undefined>): string | null;
  retainCredential(env: Record<string, string | undefined>): void;
}

// Starts an agent, or refuses naming the missing safeguard.
export function startAgent(engine: Engine, binary: string, request: StartRequest): Launch {
  const missing = missingSafeguard(engine);
  if (missing !== null) throw new Error(missing);
  return { ...engine.start(binary, request), ...(request.privateTemp === undefined ? {} : { temp: request.privateTemp }) };
}
