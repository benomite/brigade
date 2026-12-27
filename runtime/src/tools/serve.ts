import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readText, execFileSync, TOOLS_DECLARATION, readTools, type Tool } from "../shared/index.ts";
import { callTool, readSecrets, toolRefusal, type ToolResult } from "./call.ts";
import type { ScreenResult } from "../launch/proof-run.ts";
import { SPOOL, servePending } from "./spool.ts";

export type ServeOptions = { clone: string; base: string; worktrees: string; secretsFile?: string; screen?: (worktree: string, tool: Tool, args: string[]) => Promise<ScreenResult>; stateDir: string; log: (line: string) => void };

function exportBase(clone: string, base: string, into: string): void {
  const tar = join(into, "base.tar"), tree = join(into, "tree");
  mkdirSync(tree);
  const ref = [`refs/remotes/origin/${base}`, `refs/heads/${base}`].find((one) => { try { execFileSync("git", ["-C", clone, "rev-parse", "--verify", "--quiet", one], { stdio: "ignore" }); return true; } catch { return false; } });
  if (ref === undefined) throw new Error(`the base branch ${base} is not in the clone`);
  execFileSync("git", ["-C", clone, "archive", "--format=tar", "-o", tar, ref]);
  execFileSync("tar", ["-xf", tar, "-C", tree]);
}

export function handlerFor(options: Omit<ServeOptions, "worktrees">) {
  return async (name: unknown, args: unknown, worktree?: string): Promise<ToolResult> => {
    mkdirSync(options.stateDir, { recursive: true, mode: 0o700 });
    const scratch = mkdtempSync(join(options.stateDir, "brigade-tool-"));
    try {
      exportBase(options.clone, options.base, scratch);
      const root = join(scratch, "tree");
      const { tools } = readTools(readText(join(root, TOOLS_DECLARATION), `{"tools":[]}`));
      const screened = tools.find((one) => one.name === name && one.secret === undefined && one.display === true);
      if (screened !== undefined && options.screen !== undefined && worktree !== undefined && Array.isArray(args) && args.every((arg) => typeof arg === "string")) {
        const { failed, exit, output } = await options.screen(worktree, screened, args);
        options.log(`tool ${screened.name}: ${failed ?? "drawn on a virtual screen"}`);
        return failed === null ? { ok: true, exit, output, files: [] } : { ...toolRefusal(`tool “${screened.name}”: ${failed}`), exit, output };
      }
      const secrets = options.secretsFile && existsSync(options.secretsFile) ? readSecrets(readFileSync(options.secretsFile, "utf8")) : {};
      const result = await callTool({ tools, name, args, root, secrets, stateDir: options.stateDir, onRefused: (host, port) => options.log(`tool ${String(name)}: connection to ${host}:${port} refused, it is not one of the tool's hosts`) });
      options.log(`tool ${String(name).slice(0, 80)}: ${result.ok ? "done" : `failed (${result.error ?? `exit ${result.exit}`})`}`);
      return result;
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };
}

export function serveTools(options: ServeOptions): { stop(): void } {
  let busy = false;
  const served = new Map<string, Set<string>>();
  const timer = setInterval(() => {
    if (busy || !existsSync(options.worktrees)) return;
    busy = true;
    const work = readdirSync(options.worktrees).filter((name) => existsSync(join(options.worktrees, name, SPOOL))).map((name) => servePending(join(options.worktrees, name), handlerFor(options), served.get(name) ?? served.set(name, new Set()).get(name)));
    void Promise.allSettled(work).finally(() => { busy = false; });
  }, 500);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
