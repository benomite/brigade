import type { Launch } from "../kitchen/index.ts";
import { missingSafeguard, type Safeguard } from "../shared/index.ts";

export { SAFEGUARDS, missingSafeguard, type Safeguard } from "../shared/index.ts";

export type Role = "cook" | "pass" | "manager" | "supervisor" | "closer" | "second" | "conversation";
export const DENIED_COMMANDS: readonly string[] = ["git push"];

export type StartRequest = {
  role: Role;
  calibration: { model: string; effort: string };
  input: string;
  cwd: string;
  write: boolean;
  brigade?: boolean;
  environment: NodeJS.ProcessEnv;
  relay: Record<string, string>;
  sandbox: (command: string, args: string[], cwd: string, write: boolean, brigade?: boolean) => { commande: string; args: string[] };
  privateTemp?: string;
  resume?: string;
  second?: { role: string; settings: { hooks?: Record<string, unknown[]> } };
  denied?: readonly string[];
};

export interface Engine {
  id: string;
  name: string;
  safeguards: Partial<Record<Safeguard, string>>;
  start(binary: string, request: StartRequest): Launch;
  readAnswers(stream: string): string[];
  readQuota(stream: string): number;
  readQuotaEnd(stream: string, now?: number): number | null;
  credentialVariable: string;
  credentialFile(env: Record<string, string | undefined>): string | null;
  retainCredential(env: Record<string, string | undefined>): void;
}

export function startAgent(engine: Engine, binary: string, request: StartRequest): Launch {
  const missing = missingSafeguard(engine);
  if (missing !== null) throw new Error(missing);
  return { ...engine.start(binary, request), ...(request.privateTemp === undefined ? {} : { temp: request.privateTemp }) };
}
