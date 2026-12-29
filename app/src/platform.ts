import { existsSync } from "node:fs";
import { join } from "node:path";
import { THIS_COMPUTER } from "./vue/lexicon/lexicon.js";
export const isOneMac = (platform: string): boolean => platform === "darwin";

export const nameOfWorkstation = (): string => THIS_COMPUTER;
export type Shell = { commande: string; args: string[] };

export const BASH_OF_GIT = (env: Record<string, string | undefined>): string[] =>
  [
    env.CLAUDE_CODE_GIT_BASH_PATH,
    ...[env.ProgramW6432, env.ProgramFiles, env["ProgramFiles(x86)"]].map((folder) => (folder === undefined ? undefined : join(folder, "Git", "bin", "bash.exe"))),
    env.LOCALAPPDATA === undefined ? undefined : join(env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe"),
  ].filter((path): path is string => path !== undefined && path !== "");

export function shellOfWorkstation(platform: string, env: Record<string, string | undefined>, exists: (path: string) => boolean = existsSync): Shell {
  if (platform !== "win32") return { commande: env.SHELL || (isOneMac(platform) ? "/bin/zsh" : "/bin/sh"), args: ["-l"] };
  const bash = BASH_OF_GIT(env).find((path) => exists(path));
  return bash === undefined ? { commande: "powershell.exe", args: ["-NoLogo"] } : { commande: bash, args: ["--login", "-i"] };
}

export const persistentOn = (platform: string): boolean => platform !== "win32";

export const WITHOUT_SESSION = "not persistent: neither tmux nor screen runs on Windows, this shell ends with its terminal";

export const HERE = nameOfWorkstation();
