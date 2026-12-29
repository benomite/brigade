import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Role as EngineRole } from "../engine/index.ts";
import { isClosing } from "../shared/index.ts";

const ROLES = [
  "cook",
  "pass",
  "manager",
  "supervisor",
  "closer",
] as const satisfies readonly EngineRole[];
type Role = (typeof ROLES)[number];
export type TokenRecord = {
  run: string;
  at: number;
  role: Role;
  issue: number | null;
  engine: string;
  tokens: number;
};

export const tokenLedgerFile = (state: string) => join(state, "tokens.jsonl");

export function readTokenRecords(file: string): TokenRecord[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      try {
        return line === "" ? [] : [JSON.parse(line) as TokenRecord];
      } catch {
        return [];
      }
    });
}

function recordTokens(file: string, record: TokenRecord): void {
  if (readTokenRecords(file).some((one) => one.run === record.run)) return;
  appendFileSync(file, `${JSON.stringify(record)}\n`);
}

export function tokensByRole(
  records: readonly TokenRecord[],
): Record<Role, number> {
  const split = Object.fromEntries(ROLES.map((role) => [role, 0])) as Record<
    Role,
    number
  >;
  for (const record of records) split[record.role] += record.tokens;
  return split;
}

export type Ticket = { labels: string[]; title?: string; body?: string };
type Ran = { started: number; name: string; kind: Exclude<Role, "closer">; issue: number | null; dir: string };
type Engine = { id: string; readQuota: (stream: string) => number };

export function recordRunTokens(state: string, run: Ran, ticket: Ticket | undefined, engine: Engine): number {
  const stream = join(run.dir, "stream.jsonl");
  const tokens = existsSync(stream) ? engine.readQuota(readFileSync(stream, "utf8")) : 0;
  const role = run.kind === "cook" && ticket !== undefined && isClosing(ticket) ? "closer" : run.kind;
  recordTokens(tokenLedgerFile(state), { run: `${run.started}-${run.name}`, at: Date.now(), role, issue: run.issue, engine: engine.id, tokens });
  return tokens;
}

export const totalOf = (roles: Record<Role, number>) => Object.values(roles).reduce((sum, tokens) => sum + tokens, 0);

export function ticketTokens(station: string, project: string, ticket: number): string {
  const roles = tokensByRole(readTokenRecords(tokenLedgerFile(join(station, "kitchen", project))).filter((record) => record.issue === ticket));
  return JSON.stringify({ ticket, roles, total: totalOf(roles) });
}
