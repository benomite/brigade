// What a cook runs before delivering: `node runtime/src/tools/ci-checks.ts <base>`, from its worktree, once its work is committed.
// It runs the CI checks of the project's workflows that cover the files changed since `origin/<base>`, and says which ran and which cannot run here.
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { planChecks, RECORD, type CheckRecord } from "../ci-checks.ts";

const base = process.argv[2];
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (base === undefined) (console.error("usage: node runtime/src/tools/ci-checks.ts <base>, from the worktree"), process.exit(2));
if (git("status", "--porcelain") !== "") (console.error("commit your work first: the checks are run on the committed tree"), process.exit(2));
const dir = ".github/workflows";
const workflows = (() => { try { return readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => ({ name: f, text: readFileSync(join(dir, f), "utf8") })); } catch { return []; } })();
const checks = planChecks(git("diff", "--name-only", `origin/${base}...HEAD`).split("\n").filter(Boolean), workflows);
const record: CheckRecord = { tree: git("rev-parse", "HEAD^{tree}"), ran: [], red: [], notRun: [] };
for (const check of checks) {
  if (check.script === null) { record.notRun.push(`${check.id}: ${check.why}`); continue; }
  const run = spawnSync("bash", ["-ec", check.script], { encoding: "utf8", timeout: 600_000 });
  (run.status === 0 ? record.ran : record.red).push(check.id);
  if (run.status !== 0) console.error(`RED ${check.id}\n${`${run.stdout}${run.stderr}`.slice(-1500)}`);
}
writeFileSync(join(git("rev-parse", "--absolute-git-dir"), RECORD), JSON.stringify(record));
console.log(`CI checks ran: ${record.ran.join(", ") || "none"}\nCI checks red: ${record.red.join(", ") || "none"}\nCI checks not run locally: ${record.notRun.join("; ") || "none"}`);
process.exit(record.red.length > 0 ? 1 : 0);
