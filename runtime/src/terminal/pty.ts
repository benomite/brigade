import { chmodSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

export type Pty = {
  onData: (listener: (data: string) => void) => void;
  onExit: (listener: (code: number) => void) => void;
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: () => void;
};

export type PtySize = { cols: number; rows: number };
export type OpenPty = (command: string, args: string[], options: PtySize & { env: NodeJS.ProcessEnv }) => Pty;

type NodePty = {
  spawn: (command: string, args: string[], options: { name: string; cols: number; rows: number; env: NodeJS.ProcessEnv }) => Omit<Pty, "onData" | "onExit"> & {
    onData: (listener: (data: string) => void) => unknown;
    onExit: (listener: (event: { exitCode: number }) => void) => unknown;
  };
};

const NODE_PTY_DIR = join(import.meta.dirname, "..", "..", "..", "app", "node_modules", "node-pty");

export function nodePty(): OpenPty {
  const spawnHelper = join(NODE_PTY_DIR, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
  if (existsSync(spawnHelper)) chmodSync(spawnHelper, 0o755);
  const loaded = createRequire(import.meta.url)(NODE_PTY_DIR) as NodePty;
  return (command, args, options) => {
    const terminal = loaded.spawn(command, args, { name: "xterm-256color", cols: options.cols, rows: options.rows, env: options.env });
    return {
      onData: (listener) => void terminal.onData(listener),
      onExit: (listener) => void terminal.onExit((event) => listener(event.exitCode)),
      write: (data) => terminal.write(data),
      resize: (cols, rows) => terminal.resize(cols, rows),
      kill: () => terminal.kill(),
    };
  };
}
