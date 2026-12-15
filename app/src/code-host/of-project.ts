// What `main.ts` wires for a project on GitLab: the client, the token, the project's host from its `.brigade/kitchen.json`.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readProviders } from "../../../runtime/src/shared/providers.ts";
import { bodyRead, type AnswerGitHub } from "../account/board/client.ts";
import type { Writer } from "../ticket-store/store.ts";
import { githubHost } from "./github.ts";
import { gitlabHost, onAnswer } from "./gitlab.ts";
import type { CodeHost } from "./host.ts";
// A read and a write, with the token of the computer's `glab` (or `GITLAB_TOKEN`) in `PRIVATE-TOKEN`.
export const tokenOfGlab = (glab: string, env = process.env) => (): Promise<string | null> =>
  env.GITLAB_TOKEN ? Promise.resolve(env.GITLAB_TOKEN) : new Promise((resolve) => execFile(glab, ["config", "get", "token", "--host", "gitlab.com"], { windowsHide: true, timeout: 10_000, env }, (error, out) => resolve(error === null && /^\S+$/.test(out.trim()) ? out.trim() : null)));
export function gitlabClient({ token, fetch: call = fetch }: { token: () => Promise<string | null>; fetch?: typeof fetch }) {
  const send = async (method: string, path: string, body?: unknown): Promise<AnswerGitHub> => {
    const one = await token().catch(() => null);
    const headers: Record<string, string> = { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(one ? { "PRIVATE-TOKEN": one } : {}) };
    const answer = await call(`https://gitlab.com/api/v4${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) });
    return { status: answer.status, data: bodyRead(await answer.text()) };
  };
  return { lire: (path: string) => send("GET", path), ecrire: (method: string, path: string, body?: unknown) => send(method, path, body ?? (method === "DELETE" ? undefined : {})) };
}
// A project's host, from its `.brigade/kitchen.json` (`codeHost`): `hostOfAnswers` answers whole (green of main, settings), `hostOfBoard` throws on a refusal and is given for GitLab only.
type Transport = { lire: (path: string) => Promise<AnswerGitHub>; ecrire?: Writer };
export function codeHostOfFolder(folder: string): "github" | "gitlab" {
  try {
    const providers = readProviders(JSON.parse(readFileSync(join(folder, ".brigade", "kitchen.json"), "utf8")) as Record<string, unknown>);
    return "unreadable" in providers ? "github" : providers.codeHost;
  } catch { return "github"; }
}
export const hostOfAnswers = (name: "github" | "gitlab", repository: string, github: Transport, gitlab: Transport): CodeHost<AnswerGitHub> =>
  name === "gitlab" ? gitlabHost<AnswerGitHub>(repository, gitlab.lire, gitlab.ecrire, onAnswer) : githubHost(repository, github.lire, github.ecrire);
export const hostOfBoard = (name: "github" | "gitlab", repository: string, gitlab: Transport): CodeHost | undefined =>
  name === "gitlab" ? gitlabHost(repository, async (path) => onAnswer.data(await gitlab.lire(path)), gitlab.ecrire) : undefined;
