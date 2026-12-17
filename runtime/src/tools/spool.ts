// How a cook asks the kitchen for a tool: a request file in `.brigade-tools/` of its worktree, an answer file the kitchen writes beside it.
// The cook only writes a name and arguments there; the kitchen reads them as data and answers with what `callTool` returns (already masked).
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { sleep } from "../sleep.ts";
import type { ToolResult } from "./call.ts";

export const SPOOL = ".brigade-tools";
const ID = /^[a-f0-9]{16,64}$/;
const MAX_REQUEST = 1 << 20;
const is = (path: string, kind: "isDirectory" | "isFile") => { try { return lstatSync(path)[kind](); } catch { return false; } };
const isDir = (path: string) => is(path, "isDirectory");
const isFile = (path: string) => is(path, "isFile");
const writeWhole = (path: string, content: string) => { const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`; writeFileSync(temporary, content, { flag: "wx" }); renameSync(temporary, path); };

// The root of the worktree a command runs in: the nearest parent that has a `.git`.
export function worktreeOf(from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

// The cook's side: ask, wait for the answer.
export async function askTool(worktree: string, name: string, args: string[], options: { timeoutMs?: number; pollMs?: number } = {}): Promise<ToolResult> {
  const spool = join(worktree, SPOOL);
  mkdirSync(join(spool, "requests"), { recursive: true });
  mkdirSync(join(spool, "answers"), { recursive: true });
  const id = randomBytes(12).toString("hex");
  writeWhole(join(spool, "requests", `${id}.json`), JSON.stringify({ name, args }));
  const answer = join(spool, "answers", `${id}.json`);
  const limit = options.timeoutMs ?? 15 * 60_000;
  for (let waited = 0; waited < limit; waited += options.pollMs ?? 200) {
    if (isFile(answer)) {
      const result = JSON.parse(readFileSync(answer, "utf8")) as ToolResult;
      rmSync(answer, { force: true });
      return result;
    }
    await sleep(options.pollMs ?? 200);
  }
  rmSync(join(spool, "requests", `${id}.json`), { force: true });
  return { ok: false, exit: null, output: "", error: "the kitchen did not answer: it is not serving tools for this worktree", files: [] };
}

// The kitchen's side: answers every request waiting in the worktree, one at a time. A spool that is a link, or a request that is not a plain small file, is ignored.
export async function servePending(worktree: string, handle: (name: unknown, args: unknown) => Promise<ToolResult>): Promise<number> {
  const spool = join(worktree, SPOOL);
  const requests = join(spool, "requests"), answers = join(spool, "answers");
  if (![spool, requests, answers].every(isDir)) return 0;
  let served = 0;
  for (const file of readdirSync(requests).sort()) {
    const id = file.replace(/\.json$/, "");
    if (!file.endsWith(".json") || !ID.test(id)) continue;
    const path = join(requests, file);
    if (!isFile(path) || lstatSync(path).size > MAX_REQUEST) { rmSync(path, { force: true }); continue; }
    let request: { name?: unknown; args?: unknown } = {};
    try { request = JSON.parse(readFileSync(path, "utf8")) as typeof request; } catch { /* an unreadable request is refused below */ }
    rmSync(path, { force: true });
    let result: ToolResult;
    try { result = await handle(request.name, request.args); } catch { result = { ok: false, exit: null, output: "", error: "the kitchen could not run the tool", files: [] }; }
    writeWhole(join(answers, `${id}.json`), JSON.stringify(result));
    served += 1;
  }
  return served;
}
