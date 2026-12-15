// The chef's GitLab token reaches the station's host through a file only the user can read (`gitlab-token` in the station's
// directory), read by the host at its start: the launchd plist names no secret. After a GitLab sign-in the host is stopped and started again.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stopTheHostOfTheStation } from "./replacement.ts";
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
// Stops the host that holds the station, the way the app replaces a stale host (replacement.ts), and waits for it to be gone.
export async function stopTheHostOf(root: string): Promise<string | undefined> {
  const pid = holdingOfTheStation(root);
  return pid === undefined ? undefined : stopTheHostOfTheStation(root, pid);
}
// After a GitLab sign-in: the token is kept for the host, the host is stopped, then `restart` starts the station the way the app does
// (launchd on a Mac) — the new host reads the token at its start.
export async function restartTheHostWithTheToken(o: { root: string; token: string | null; restart: () => Promise<string | undefined> }): Promise<string | undefined> {
  if (o.token === null) return undefined;
  keepTheTokenForTheHost(o.root, o.token);
  return (await stopTheHostOf(o.root)) ?? o.restart();
}
