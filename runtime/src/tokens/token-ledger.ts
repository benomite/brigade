import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Role as EngineRole } from "../engine/index.ts";
import { isClosing, TOKEN_ROLES } from "../shared/index.ts";

const ROLES = TOKEN_ROLES satisfies readonly EngineRole[];
type Role = (typeof TOKEN_ROLES)[number];
type TokenRecord = {
  run: string;
  at: number;
  role: Role;
  issue: number | null;
  engine: string;
  tokens: number;
};

export const tokenLedgerFile = (state: string) => join(state, "tokens.jsonl");

function readJsonLines<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      try {
        return line === "" ? [] : [JSON.parse(line) as T];
      } catch {
        return [];
      }
    });
}

export const readTokenRecords = (file: string) => readJsonLines<TokenRecord>(file);

function recordTokens(file: string, record: TokenRecord): void {
  if (readTokenRecords(file).some((one) => one.run === record.run)) return;
  appendFileSync(file, `${JSON.stringify(record)}\n`);
}

function tokensByRole(records: readonly TokenRecord[]): Record<Role, number> {
  const split = Object.fromEntries(ROLES.map((role) => [role, 0])) as Record<Role, number>;
  for (const record of records) split[record.role] += record.tokens;
  return split;
}

function splitTokens(records: readonly TokenRecord[]) {
  const roles = tokensByRole(records);
  return { roles, total: Object.values(roles).reduce((sum, tokens) => sum + tokens, 0) };
}

export const ledgerOf = (station: string, project: string) => readTokenRecords(tokenLedgerFile(join(station, "kitchen", project)));

function splitsByTicket(station: string, project: string): Record<number, ReturnType<typeof splitTokens>> {
  const records = ledgerOf(station, project);
  const tickets = new Set(records.flatMap(({ issue }) => (issue === null ? [] : [issue])));
  return Object.fromEntries([...tickets].map((ticket) => [ticket, splitTokens(records.filter(({ issue }) => issue === ticket))]));
}

function totalOfProject(station: string, project: string) {
  const records = ledgerOf(station, project);
  const firstRunAt = records.length === 0 ? null : new Date(Math.min(...records.map(({ at }) => at))).toISOString();
  return { ...splitTokens(records), firstRunAt };
}

export const tokenSplits = { records: ledgerOf, of: splitTokens, byTicket: splitsByTicket, ofProject: totalOfProject };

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

type SentBack = { ticket: number; at: number };

const sentBackFile = (state: string) => join(state, "sent-back.jsonl");

export const sentBackLedger = {
  record: (state: string, ticket: number): void => appendFileSync(sentBackFile(state), `${JSON.stringify({ ticket, at: Date.now() } satisfies SentBack)}\n`),
  of: (station: string, project: string): SentBack[] => readJsonLines<SentBack>(sentBackFile(join(station, "kitchen", project))),
};
