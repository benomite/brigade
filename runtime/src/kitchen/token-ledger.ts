import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROLES = ["cook", "pass", "manager", "supervisor", "closer"] as const;
export type Role = (typeof ROLES)[number];
export type TokenRecord = { run: string; at: number; role: Role; issue: number | null; engine: string; tokens: number };

export const tokenLedgerFile = (state: string) => join(state, "tokens.jsonl");

export function readTokenRecords(file: string): TokenRecord[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").flatMap((line) => {
    try { return line === "" ? [] : [JSON.parse(line) as TokenRecord]; } catch { return []; }
  });
}

export function recordTokens(file: string, record: TokenRecord): void {
  if (readTokenRecords(file).some((one) => one.run === record.run)) return;
  appendFileSync(file, `${JSON.stringify(record)}\n`);
}

export function tokensByRole(records: readonly TokenRecord[], issue: number): Record<Role, number> {
  const split = Object.fromEntries(ROLES.map((role) => [role, 0])) as Record<Role, number>;
  for (const record of records) if (record.issue === issue) split[record.role] += record.tokens;
  return split;
}
