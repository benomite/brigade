// The `gh` transport: how the kitchen talks to GitHub.
import { execFile } from "../../shared/sans-invite.ts";
export type Gh = (args: string[], input?: string) => Promise<string>;
// A `gh` that never answers would stop the whole turn, silently, for every project after it: it is stopped after two minutes
// (`BRIGADE_GH_LIMIT_SECONDS`, a test's) and fails as a temporary error, which decides nothing (#5977).
export const ghCli = (bin: string, env: NodeJS.ProcessEnv): Gh => (args, input) =>
  new Promise((resolve, reject) => {
    const limit = Number(env.BRIGADE_GH_LIMIT_SECONDS || 120) * 1000;
    const child = execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024, timeout: limit, killSignal: "SIGKILL" }, (error, stdout, stderr) => (error ? reject(new Error(`gh ${args.slice(0, 3).join(" ")}: ${(error as { killed?: boolean }).killed === true ? `timed out after ${limit / 1000} s, its time limit` : stderr.trim() || error.message}`)) : resolve(stdout)));
    child.stdin?.on("error", () => {}); // a `gh` that exits before reading its input fails through the callback, never the kitchen (EPIPE)
    child.stdin?.end(input ?? "");
  });
