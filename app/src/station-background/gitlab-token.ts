// The chef's GitLab token reaches the station's host through a file only the user can read (`gitlab-token` in the station's
// directory), read by the host at its start: the launchd plist names no secret. After a GitLab sign-in the host is stopped and started again.
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "../sleep.ts";
import { holdingOfTheStation } from "../workstation/station.ts";

export const TOKEN_FILE = "gitlab-token";
export function keepTheTokenForTheHost(root: string, token: string): void {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, TOKEN_FILE), `${token}\n`, { mode: 0o600 });
  chmodSync(join(root, TOKEN_FILE), 0o600);
}
export function readTheTokenForTheHost(root: string): string | null {
  try {
    const token = readFileSync(join(root, TOKEN_FILE), "utf8").trim();
    return token !== "" && !/\s/.test(token) ? token : null;
  } catch {
    return null;
  }
}
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
// Stops the host that holds the station (SIGTERM, which stops its station with it; `taskkill` on Windows) and waits for it to be gone.
export async function stopTheHostOf(root: string, waitMs = 30_000): Promise<string | undefined> {
  const pid = holdingOfTheStation(root);
  if (pid === undefined) return undefined;
  if (process.platform === "win32") await new Promise<void>((done) => execFile("taskkill", ["/PID", String(pid), "/T", "/F"], () => done()));
  else process.kill(pid, "SIGTERM");
  for (const end = Date.now() + waitMs; alive(pid) || holdingOfTheStation(root) === pid; await sleep(100)) if (Date.now() >= end) return `the host (pid ${pid}) did not stop within ${Math.round(waitMs / 1000)} s`;
  return undefined;
}
// After a GitLab sign-in: the token is kept for the host, the host is stopped, then `restart` starts the station the way the app does
// (launchd on a Mac) — the new host reads the token at its start.
export async function restartTheHostWithTheToken(o: { root: string; token: string | null; restart: () => Promise<string | undefined>; waitMs?: number }): Promise<string | undefined> {
  if (o.token === null) return undefined;
  keepTheTokenForTheHost(o.root, o.token);
  return (await stopTheHostOf(o.root, o.waitMs)) ?? o.restart();
}
