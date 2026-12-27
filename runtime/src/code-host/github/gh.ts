import { execFile } from "../../shared/index.ts";
export type Gh = (args: string[], input?: string) => Promise<string>;
export const ghCli = (bin: string, env: NodeJS.ProcessEnv): Gh => (args, input) =>
  new Promise((resolve, reject) => {
    const limit = Number(env.BRIGADE_GH_LIMIT_SECONDS || 120) * 1000;
    const child = execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024, timeout: limit, killSignal: "SIGKILL" }, (error, stdout, stderr) => (error ? reject(new Error(`gh ${args.slice(0, 3).join(" ")}: ${(error as { killed?: boolean }).killed === true ? `timed out after ${limit / 1000} s, its time limit` : stderr.trim() || error.message}`)) : resolve(stdout)));
    child.stdin?.on("error", () => {});
    child.stdin?.end(input ?? "");
  });
