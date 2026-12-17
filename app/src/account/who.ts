// Who the app acts as on the provider: the login of the account the token belongs to, or null when nobody is signed in.
import type { CallGitHub } from "./board/client.ts";

export async function whoIs(token: () => Promise<string | null>, read: CallGitHub): Promise<string | null> {
  if ((await token()) === null) return null;
  const answer = (await read("/user")).data as Record<string, unknown> | null;
  return typeof answer?.login === "string" ? answer.login : null;
}

// The same on gitlab.com: `GET /user` answers the account's `username`.
export async function whoIsOnGitLab(token: () => Promise<string | null>, read: CallGitHub): Promise<string | null> {
  if ((await token()) === null) return null;
  const answer = (await read("/user")).data as Record<string, unknown> | null;
  return typeof answer?.username === "string" ? answer.username : null;
}
