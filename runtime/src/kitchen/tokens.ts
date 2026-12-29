import { join } from "node:path";
import { readTokenRecords, tokenLedgerFile, tokensByRole } from "./token-ledger.ts";

const [project, ticket] = process.argv.slice(2);
const root = process.env.BRIGADE_STATION_DIR;
if (root === undefined || project === undefined || !/^\d+$/.test(ticket ?? "")) {
  console.error("usage: BRIGADE_STATION_DIR=<station> node runtime/src/kitchen/tokens.ts <project> <ticket>");
  process.exit(2);
}
const split = tokensByRole(readTokenRecords(tokenLedgerFile(join(root, "kitchen", project))), Number(ticket));
console.log(JSON.stringify({ ticket: Number(ticket), roles: split, total: Object.values(split).reduce((sum, tokens) => sum + tokens, 0) }));
