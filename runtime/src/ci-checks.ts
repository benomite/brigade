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
// The lines under the key at `at` (deeper than it, blank lines included).
function under(lines: string[], at: number): string[] {
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() !== "" && indentOf(line) <= indentOf(lines[at] as string)) break;
    out.push(line);
  }
  return out;
}
// The value of `key:` as a list, inline (`[a, b]`) or as `- item` lines; `null` when the key is absent.
function listOf(lines: string[], key: string): string[] | null {
  const at = lines.findIndex((line) => line.trim().startsWith(`${key}:`));
  if (at < 0) return null;
  const inline = (lines[at] as string).trim().slice(key.length + 1).trim();
  const items = inline !== "" ? inline.replace(/^\[|\]$/g, "").split(",") : under(lines, at).filter((line) => line.trim().startsWith("- ")).map((line) => line.trim().slice(2));
  return items.map((item) => item.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
}
const matches = (glob: string, file: string) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\//g, "\u0000").replace(/\*\*/g, "\u0001").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, "(.*/)?").replace(/\u0001/g, ".*")}$`).test(file) || (glob.endsWith("/") && file.startsWith(glob));
// The `run:` scripts of a job's lines, in order.
function scriptsOf(lines: string[]): string[] {
  const out: string[] = [];
  lines.forEach((line, i) => {
    const run = /^(\s*(?:-\s+)?)run:\s*(.*)$/.exec(line);
    if (run === null) return;
    const value = (run[2] as string).trim();
    out.push(/^[|>][-+]?$/.test(value) ? under(lines, i).map((l) => l.slice(indentOf(under(lines, i)[0] as string))).join("\n") : value.replace(/^["']|["']$/g, ""));
  });
  return out;
}

// The checks of the workflows that run on a pull request touching `changed`: one per job.
export function planChecks(changed: string[], workflows: Workflow[]): Check[] {
  const checks: Check[] = [];
  for (const { name, text } of workflows) {
    const lines = text.split("\n");
    const pr = lines.findIndex((line) => /^\s*pull_request:/.test(line));
    if (pr < 0 || changed.length === 0) continue;
    const filters = under(lines, pr), paths = listOf(filters, "paths"), ignored = listOf(filters, "paths-ignore");
    const touched = changed.filter((file) => (paths === null || paths.some((glob) => matches(glob, file))) && !(ignored ?? []).some((glob) => matches(glob, file)));
    if (touched.length === 0) continue;
    const jobs = lines.findIndex((line) => /^jobs:/.test(line));
    if (jobs < 0) continue;
    const topEnv = lines.findIndex((line) => /^env:\s*$/.test(line)), shared = topEnv < 0 ? "" : under(lines, topEnv).join("\n");
    const head = lines.slice(0, jobs).join("\n"), body = under(lines, jobs), step = indentOf(body.find((line) => line.trim() !== "") ?? "");
    body.forEach((line, i) => {
      if (indentOf(line) !== step || !/^\s*[\w-]+:\s*$/.test(line)) return;
      const job = under(body, i), id = `${name} / ${line.trim().slice(0, -1)}`;
      const os = /^\s*runs-on:\s*(.*)$/m.exec(job.join("\n"))?.[1]?.trim() ?? "";
      const scripts = scriptsOf(job).filter((script) => !/^(sudo |apt|(npm|yarn|pnpm) (ci|install)\b)/.test(script.trim()));
      if (!/^["']?ubuntu/.test(os)) checks.push({ id, script: null, why: `runs on ${os || "a runner this station does not have"}` });
      else if (scripts.length === 0) return;
      else if (job.some((l) => /^\s*(-\s+)?(working-directory|services|container):/.test(l)) || head.includes("working-directory:")) checks.push({ id, script: null, why: "it runs in another directory or in a container/services" });
      else if (job.some((l) => l.includes("${{") || /^\s*(-\s+)?if:.*\b(github|needs|matrix|inputs|vars|secrets)\./.test(l)) || shared.includes("${{")) checks.push({ id, script: null, why: "it reads GitHub's context (${{ }})" });
      else checks.push({ id, script: scripts.join("\n"), why: "" });
    });
  }
  return checks;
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
