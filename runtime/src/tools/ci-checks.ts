// What a cook runs before delivering: `node runtime/src/tools/ci-checks.ts <base>`, from its worktree, once its work is committed.
// It runs the CI checks of the project's workflows that cover the files changed since `origin/<base>`, and says which ran and which cannot run here.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { planChecks, RECORD, type CheckRecord } from "../ci-checks.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (process.argv[2] === undefined || git("status", "--porcelain") !== "") (console.error("usage: node runtime/src/tools/ci-checks.ts <base>, from the worktree, with its work committed"), process.exit(2));
const record: CheckRecord = { tree: git("rev-parse", "HEAD^{tree}"), ran: [], red: [], notRun: [] };
for (const { id, script, why } of planChecks(git("diff", "--name-only", `origin/${process.argv[2]}...HEAD`).split("\n"), git("ls-files", ".github/workflows").split("\n").filter((f) => /\.ya?ml$/.test(f)).map((f) => ({ name: f.slice(f.lastIndexOf("/") + 1), text: readFileSync(f, "utf8") })))) {
  const run = script === null ? null : spawnSync("bash", ["-ec", script], { encoding: "utf8", timeout: 600_000 });
  if (run === null) record.notRun.push(`${id}: ${why}`);
  else (run.status === 0 ? record.ran : record.red).push(id);
  if (run !== null && run.status !== 0) console.error(`RED ${id}\n${`${run.stdout}${run.stderr}`.slice(-1500)}`);
}
writeFileSync(`${git("rev-parse", "--absolute-git-dir")}/${RECORD}`, JSON.stringify(record));
console.log(`CI checks ran: ${record.ran.join(", ") || "none"}\nCI checks red: ${record.red.join(", ") || "none"}\nCI checks not run locally: ${record.notRun.join("; ") || "none"}`);
process.exit(record.red.length > 0 ? 1 : 0);
