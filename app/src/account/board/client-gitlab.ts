// The app's access to gitlab.com's REST API (v4), the counterpart of client.ts for a project whose tickets are on GitLab: the same `CallGitHub`
// shape (a path, an answer), so the board reads both the same way. Its token is the one of the computer's `glab` (`tokenOfGlab`).
import { execFile } from "node:child_process";
import type { CallGitHub, OptionsClient } from "./client.ts";
import { API_GITLAB } from "../../ticket-store/gitlab.ts";

export function clientGitLab({ jeton: token, envoyer: send }: OptionsClient): CallGitHub {
  return async (path, added) => {
    // A token that cannot be read does not stop the read: it goes without, and GitLab says what it refuses.
    const readOne = await token().catch(() => null);
    const headers: Record<string, string> = { Accept: "application/json", ...added };
    if (readOne !== null && readOne !== "") headers.Authorization = `Bearer ${readOne}`;
    return send(`${API_GITLAB}${path}`, headers);
  };
}

// The gitlab.com token of this computer: `GITLAB_TOKEN`, else the one `glab` keeps; none without either.
export function tokenOfGlab(settings: { glab: string; delaiMs: number; env?: NodeJS.ProcessEnv }): () => Promise<string | null> {
  const env = settings.env ?? process.env;
  return () =>
    (env.GITLAB_TOKEN ?? "").trim() !== ""
      ? Promise.resolve((env.GITLAB_TOKEN as string).trim())
      : new Promise((resolve) => {
          execFile(settings.glab, ["config", "get", "token", "--host", "gitlab.com"], { windowsHide: true, timeout: settings.delaiMs, env: { ...env, NO_COLOR: "1" } }, (error, output) => {
            const token = output.trim();
            resolve(error === null && token !== "" && !/\s/.test(token) ? token : null);
          });
        });
}
