// The kitchen serves the tool requests of its cooks. The declaration AND the command come from the base branch (a pristine export),
// never from the cook's worktree, which the kitchen never gives a tool (no BRIGADE_SOURCE): it would render the cook's own JavaScript outside the sandbox. A cook that rewrote a script or the declaration would otherwise run its own code with the secret.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "../sans-invite.ts";
import { TOOLS_DECLARATION, readTools } from "../shared/tools-declaration.ts";
import { callTool, readSecrets, type ToolResult } from "./call.ts";
import { SPOOL, servePending } from "./spool.ts";

// The Brigade install the kitchen runs from: it holds the tools' installed dependencies (the base copy is a bare export, without node_modules).
const KITCHEN_REPO = join(import.meta.dirname, "..", "..", "..");

export type ServeOptions = { clone: string; base: string; worktrees: string; secretsFile?: string; stateDir: string; log: (line: string) => void; intervalMs?: number };

// The base branch exported to a temporary directory: its tools, and the files their commands are.
function exportBase(clone: string, base: string, into: string): void {
  const tar = join(into, "base.tar"), tree = join(into, "tree");
  mkdirSync(tree);
  const ref = [`refs/remotes/origin/${base}`, `refs/heads/${base}`].find((one) => { try { execFileSync("git", ["-C", clone, "rev-parse", "--verify", "--quiet", one], { stdio: "ignore" }); return true; } catch { return false; } });
  if (ref === undefined) throw new Error(`the base branch ${base} is not in the clone`);
  execFileSync("git", ["-C", clone, "archive", "--format=tar", "-o", tar, ref]);
  execFileSync("tar", ["-xf", tar, "-C", tree]);
}

export function handlerFor(options: Pick<ServeOptions, "clone" | "base" | "secretsFile" | "stateDir" | "log">) {
  return async (name: unknown, args: unknown, _worktree?: string): Promise<ToolResult> => {
    mkdirSync(options.stateDir, { recursive: true, mode: 0o700 });
    const scratch = mkdtempSync(join(options.stateDir, "brigade-tool-"));
    try {
      exportBase(options.clone, options.base, scratch);
      const root = join(scratch, "tree");
      const declaration = existsSync(join(root, TOOLS_DECLARATION)) ? readFileSync(join(root, TOOLS_DECLARATION), "utf8") : `{"tools":[]}`;
      const { tools } = readTools(declaration);
      let secrets: Record<string, string> = {};
      try { secrets = options.secretsFile ? readSecrets(readFileSync(options.secretsFile, "utf8")) : {}; } catch { /* no readable secrets: a tool that needs one says so */ }
      const result = await callTool({ tools, name, args, root, secrets, stateDir: options.stateDir, env: { BRIGADE_KITCHEN_REPO: KITCHEN_REPO, BRIGADE_CAPTURE_CHROME: process.env.BRIGADE_CAPTURE_CHROME ?? "" }, onRefused: (host, port) => options.log(`tool ${String(name)}: connection to ${host}:${port} refused, it is not one of the tool's hosts`) });
      options.log(`tool ${String(name).slice(0, 80)}: ${result.ok ? "done" : `failed (${result.error ?? `exit ${result.exit}`})`}`);
      return result;
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };
}

// Looks for requests in every worktree of the project, until stopped.
export function serveTools(options: ServeOptions): { stop(): void } {
  let busy = false;
  const served = new Map<string, Set<string>>();
  const timer = setInterval(() => {
    if (busy || !existsSync(options.worktrees)) return;
    busy = true;
    const work = readdirSync(options.worktrees).filter((name) => existsSync(join(options.worktrees, name, SPOOL))).map((name) => servePending(join(options.worktrees, name), handlerFor(options), served.get(name) ?? served.set(name, new Set()).get(name)));
    void Promise.allSettled(work).finally(() => { busy = false; });
  }, options.intervalMs ?? 500);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
