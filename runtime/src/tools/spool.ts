// How a cook asks the kitchen for a tool: a request file in `.brigade-tools/` of its worktree. The kitchen never writes into the worktree:
// it reads the request as data and writes the answer (what `callTool` returns, already masked) into a file beside the worktree, which the
// cook only reads. The cook's own command creates the tool's files in the worktree from that answer, with the cook's own rights.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { sleep } from "../sleep.ts";
import type { ToolResult } from "./call.ts";

export const SPOOL = ".brigade-tools";
const ID = /^[a-f0-9]{16,64}$/;
const MAX_REQUEST = 1 << 20;
const is = (path: string, kind: "isDirectory" | "isFile") => { try { return lstatSync(path)[kind](); } catch { return false; } };
const isDir = (path: string) => is(path, "isDirectory");
const isFile = (path: string) => is(path, "isFile");
const ANSWERS_KEPT = 16;

// Where the kitchen puts the answers to a worktree: beside it, out of the cook's writing reach (a map from request id to answer).
export const answersOf = (worktree: string) => `${worktree}.tools.json`;

// The root of the worktree a command runs in: the nearest parent that has a `.git`.
export function worktreeOf(from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

// The files of an answer, created in the worktree by the cook's own process: a path that leaves the worktree or reaches `.git` is skipped.
export function materialize(worktree: string, result: ToolResult): string[] {
  const made: string[] = [];
  for (const { path, data } of result.written ?? []) {
    const target = resolve(worktree, path), inside = relative(worktree, target);
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside) || inside.split(/[\\/]/)[0] === ".git") continue;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(data, "base64"));
    made.push(inside);
  }
  return made;
}

// The cook's side: ask, wait for the answer, create the files.
export async function askTool(worktree: string, name: string, args: string[], options: { timeoutMs?: number; pollMs?: number } = {}): Promise<ToolResult> {
  const spool = join(worktree, SPOOL);
  mkdirSync(join(spool, "requests"), { recursive: true });
  const id = randomBytes(12).toString("hex");
  const request = join(spool, "requests", `${id}.json`);
  writeFileSync(`${request}.tmp`, JSON.stringify({ name, args }), { flag: "wx" });
  renameSync(`${request}.tmp`, request);
  const limit = options.timeoutMs ?? 15 * 60_000;
  for (let waited = 0; waited < limit; waited += options.pollMs ?? 200) {
    const answer = readAnswers(answersOf(worktree))[id];
    if (answer !== undefined) {
      rmSync(request, { force: true });
      const { written, ...rest } = answer;
      return { ...rest, files: materialize(worktree, answer).sort() };
    }
    await sleep(options.pollMs ?? 200);
  }
  rmSync(request, { force: true });
  return { ok: false, exit: null, output: "", error: "the kitchen did not answer: it is not serving tools for this worktree", files: [] };
}

function readAnswers(path: string): Record<string, ToolResult> {
  try { return JSON.parse(readFileSync(path, "utf8")) as Record<string, ToolResult>; } catch { return {}; }
}

// The kitchen's side: answers every request waiting in the worktree it has not served yet, one at a time. A spool that is a link, or a
// request that is not a plain small file, is ignored. The answer goes into the file beside the worktree, rewritten in place (the cook's
// sandbox holds that very file, read-only).
export async function servePending(worktree: string, handle: (name: unknown, args: unknown, worktree: string) => Promise<ToolResult>, served: Set<string> = new Set()): Promise<number> {
  const spool = join(worktree, SPOOL);
  const requests = join(spool, "requests");
  if (![spool, requests].every(isDir)) return 0;
  let count = 0;
  for (const file of readdirSync(requests).sort()) {
    const id = file.replace(/\.json$/, "");
    if (!file.endsWith(".json") || !ID.test(id) || served.has(id)) continue;
    const path = join(requests, file);
    if (!isFile(path) || lstatSync(path).size > MAX_REQUEST) continue;
    served.add(id);
    let request: { name?: unknown; args?: unknown } = {};
    try { request = JSON.parse(readFileSync(path, "utf8")) as typeof request; } catch { /* an unreadable request is refused below */ }
    let result: ToolResult;
    try { result = await handle(request.name, request.args, worktree); } catch { result = { ok: false, exit: null, output: "", error: "the kitchen could not run the tool", files: [] }; }
    const answers = readAnswers(answersOf(worktree));
    answers[id] = result;
    const kept = Object.fromEntries(Object.entries(answers).slice(-ANSWERS_KEPT));
    writeFileSync(answersOf(worktree), JSON.stringify(kept));
    count += 1;
  }
  return count;
}
