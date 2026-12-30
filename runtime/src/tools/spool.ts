import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { attempt, readJson, sleep } from "../shared/index.ts";
import type { ToolResult } from "./call.ts";

export const SPOOL = ".brigade-tools";
const ID = /^[a-f0-9]{16,64}$/;
const is = (path: string, kind: "isDirectory" | "isFile") => attempt(() => lstatSync(path)[kind](), false);

export const answersOf = (worktree: string) => `${worktree}.tools.json`;

export function worktreeOf(from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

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

export async function askTool(worktree: string, name: string, args: string[], options: { timeoutMs?: number; pollMs?: number } = {}): Promise<ToolResult> {
  const spool = join(worktree, SPOOL);
  mkdirSync(join(spool, "requests"), { recursive: true });
  const id = randomBytes(12).toString("hex");
  const request = join(spool, "requests", `${id}.json`);
  writeFileSync(`${request}.tmp`, JSON.stringify({ name, args }), { flag: "wx" });
  renameSync(`${request}.tmp`, request);
  const limit = options.timeoutMs ?? 15 * 60_000;
  for (let waited = 0; waited < limit; waited += options.pollMs ?? 200) {
    const answer = readJson<Record<string, ToolResult>>(answersOf(worktree), {})[id];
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

export async function servePending(worktree: string, handle: (...call: [unknown, unknown, string]) => Promise<ToolResult>, served = new Set<string>()): Promise<number> {
  const spool = join(worktree, SPOOL);
  const requests = join(spool, "requests");
  if (![spool, requests].every((one) => is(one, "isDirectory"))) return 0;
  let count = 0;
  for (const file of readdirSync(requests).sort()) {
    const id = file.replace(/\.json$/, "");
    if (!file.endsWith(".json") || !ID.test(id) || served.has(id)) continue;
    const path = join(requests, file);
    if (!attempt(() => { const stat = lstatSync(path); return stat.isFile() && stat.size <= 1 << 20; }, false)) continue;
    served.add(id);
    const request = readJson<{ name?: unknown; args?: unknown }>(path, {});
    let result: ToolResult;
    try { result = await handle(request.name, request.args, worktree); } catch { result = { ok: false, exit: null, output: "", error: "the kitchen could not run the tool", files: [] }; }
    const answers = readJson<Record<string, ToolResult>>(answersOf(worktree), {});
    answers[id] = result;
    const kept = Object.fromEntries(Object.entries(answers).slice(-16));
    writeFileSync(answersOf(worktree), JSON.stringify(kept));
    count += 1;
  }
  return count;
}
