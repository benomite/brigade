// The checks a project's CI will run on a ticket's branch, chosen from the files it changed (#6137): read from the project's
// workflows, in any project. The cook runs them (`tools/ci-checks.ts`) before delivering; the kitchen refuses a delivery whose
// checks were not run green on its tree (`ciGate`). A job that cannot run on this station is named, and blocks nothing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Git } from "./worktree-git.ts";
export type Check = { id: string; script: string | null; why: string };
type Workflow = { name: string; text: string };

const indentOf = (line: string) => line.length - line.trimStart().length;
// The lines under the line `at` (deeper than it, blank lines included).
const under = (lines: string[], at: number) => {
  const end = lines.findIndex((line, i) => i > at && line.trim() !== "" && indentOf(line) <= indentOf(lines[at] as string));
  return lines.slice(at + 1, end < 0 ? undefined : end);
};
// The value of `key:` in `block` as a list, inline (`[a, b]`) or as `- item` lines; `null` when the key is absent.
const listOf = (block: string, key: string) => (new RegExp(`${key}:(.*(?:\\n\\s*-.*)*)`).exec(block)?.[1] ?? null)?.split(/[\n,[\]]/).map((item) => item.trim().replace(/^-\s*/, "").replace(/^["']|["']$/g, "")).filter(Boolean) ?? null;
const matches = (glob: string, file: string) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\//g, "\u0000").replace(/\*\*/g, "\u0001").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, "(.*/)?").replace(/\u0001/g, ".*")}$`).test(file) || (glob.endsWith("/") && file.startsWith(glob));
// The `run:` scripts of a job, in order, without the installs.
const scriptsOf = (job: string[]) => job.flatMap((line, i) => {
  const run = /^\s*(?:-\s+)?run:\s*(.*)$/.exec(line)?.[1]?.trim();
  const body = under(job, i);
  return run === undefined ? [] : [/^[|>][-+]?$/.test(run) ? body.map((l) => l.slice(indentOf(body[0] as string))).join("\n").trimEnd() : run.replace(/^["']|["']$/g, "")];
}).filter((script) => !/^(sudo |apt|(npm|yarn|pnpm) (ci|install)\b)/.test(script.trim()));

// The checks of the workflows that run on a pull request touching `changed`: one per job.
export function planChecks(changed: string[], workflows: Workflow[]): Check[] {
  return workflows.flatMap(({ name, text }) => {
    const lines = text.split("\n"), pr = lines.findIndex((line) => /^\s*pull_request:/.test(line)), jobs = lines.findIndex((line) => /^jobs:/.test(line));
    const filters = pr < 0 ? "" : under(lines, pr).join("\n"), paths = listOf(filters, "paths"), ignored = listOf(filters, "paths-ignore") ?? [];
    if (pr < 0 || jobs < 0 || !changed.some((file) => (paths ?? [file]).some((glob) => glob === file || matches(glob, file)) && !ignored.some((glob) => matches(glob, file)))) return [];
    const head = lines.slice(0, jobs).join("\n"), step = " ".repeat(indentOf(lines.slice(jobs + 1).find((line) => line.trim() !== "") ?? ""));
    return lines.slice(jobs + 1).join("\n").split(new RegExp(`^(?=${step}[\\w-]+:\\s*$)`, "m")).filter(Boolean).flatMap((text) => {
      const job = text.split("\n"), id = `${name} / ${job[0]?.trim().slice(0, -1)}`, os = /^\s*runs-on:\s*(.*)$/m.exec(text)?.[1]?.trim() ?? "", script = scriptsOf(job).join("\n");
      const why = !/^["']?ubuntu/.test(os) ? `runs on ${os || "a runner this station does not have"}` : /^\s*(-\s+)?(working-directory|services|container):/m.test(text) || head.includes("working-directory:") ? "it runs in another directory or in a container/services" : /\$\{\{|^\s*(-\s+)?if:.*\b(github|needs|matrix|inputs|vars|secrets)\./m.test(text) || /\$\{\{/.test(head) ? "it reads GitHub's context (${{ }})" : "";
      return script === "" && why === "" ? [] : [{ id, script: why === "" ? script : null, why }];
    });
  });
}

// What the cook's run leaves in its ticket repository, read by the kitchen: the tree it ran on and the checks, by verdict.
export type CheckRecord = { tree: string; ran: string[]; red: string[]; notRun: string[] };
export const CI_CHECKS = fileURLToPath(new URL("./tools/ci-checks.ts", import.meta.url));
export const RECORD = "brigade-ci-checks.json";

// The reason a delivery goes back to its cook, `null` when its checks ran green on its tree or none applies.
export function ciGate(checks: Check[], record: CheckRecord | null, tree: string, command: string): string | null {
  const wanted = checks.filter((check) => check.script !== null);
  if (wanted.length === 0) return null;
  if (record === null || record.tree !== tree) return `the CI checks that cover its files (${wanted.map((check) => check.id).join(", ")}) were not run on this delivery: commit, then run \`${command}\`, fix what is red and deliver`;
  return record.red.length > 0 ? `the CI checks ${record.red.join(", ")} are red on its branch: fix them (\`${command}\`) before delivering` : null;
}

// The gate of a delivery read in the clone (`head` is fetched there) and in its cook's ticket repository `folder`.
export async function deliveryCheck(git: Git, clone: string, folder: string, base: string, head: string, command: string): Promise<string | null> {
  const lines = async (...args: string[]) => (await git(clone, args)).split("\n").filter(Boolean);
  const names = (await lines("ls-tree", "--name-only", head, ".github/workflows/")).filter((file) => /\.ya?ml$/.test(file));
  const checks = planChecks(await lines("diff", "--name-only", `origin/${base}...${head}`), await Promise.all(names.map(async (file) => ({ name: file.slice(file.lastIndexOf("/") + 1), text: await git(clone, ["show", `${head}:${file}`]) }))));
  const record = (() => { try { return JSON.parse(readFileSync(join(folder, ".git", RECORD), "utf8")) as CheckRecord; } catch { return null; } })();
  return ciGate(checks, record, (await git(clone, ["rev-parse", `${head}^{tree}`])).trim(), command);
}
