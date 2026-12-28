import { attempt, LIMITS, spawn, writeWhole } from "../shared/index.ts";
import { maskCredentials } from "../relay/index.ts";
import type { CommandLine } from "./command.ts";
import { exportLines, withExports } from "./exports.ts";

const OUTPUT_LIMIT = 1 << 20;

export function startAfterSetup([order = "{}", agent = "", ...agentArgs]: string[]): void {
  const { setup, exports } = JSON.parse(order) as { setup: CommandLine; exports?: string };
  const withoutCredentials = Object.fromEntries(Object.entries(process.env).filter(([, value]) => maskCredentials(value ?? "").masques === 0));
  let output = "";
  const preparing = spawn(setup.commande, setup.args, { env: withoutCredentials, stdio: ["ignore", "pipe", "inherit"], timeout: LIMITS.setupSeconds * 1000, killSignal: "SIGKILL" });
  preparing.stdout?.on("data", (piece: Buffer) => {
    process.stderr.write(piece);
    output = (output + piece.toString()).slice(-OUTPUT_LIMIT);
  });
  preparing.once("error", (error) => process.stderr.write(`the project's worktree setup did not start: ${error.message}\n`));
  preparing.once("close", () => {
    const lines = exportLines(output);
    if (exports !== undefined) attempt(() => writeWhole(exports, lines.map((line) => `${line}\n`).join("")), undefined);
    const started = spawn(agent, agentArgs, { env: exports === undefined ? withExports(process.env, lines) : process.env, stdio: "inherit" });
    started.once("error", (error) => {
      process.stderr.write(`${error.message}\n`);
      process.exit(127);
    });
    started.once("exit", (code, signal) => (signal === null ? process.exit(code ?? 1) : process.kill(process.pid, signal)));
  });
}
