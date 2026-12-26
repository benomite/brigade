import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { openToOthers } from "../../shared/index.ts";

export const CODEX_HOME_VARIABLE = "BRIGADE_CODEX_HOME";
export const credentialsFile = (folder: string) => join(folder, "auth.json");

export type Launch = { code: number | null; output: string };
export type Launcher = (command: string, args: string[], env: Record<string, string>, entry?: string) => Promise<Launch>;
export type State = { holds: true } | { holds: false; reason: string };

function tellRefusal(output: string, code: number | null): string {
  const word = output.trim().split("\n").findLast((line) => line.trim() !== "")?.trim() ?? "";
  if (/expired|expir/i.test(output)) return "the Codex sign-in has expired — sign in again";
  if (/not logged in|logged out|no credential/i.test(output)) return "the station is not signed in to Codex — sign in";
  if (/401|403|unauthori[sz]ed|invalid|refused|denied|revoked|forbidden/i.test(output)) return "OpenAI refused the Codex sign-in (the subscription or the key is not accepted) — sign in again";
  return `the Codex sign-in does not hold (\`codex login status\` gave ${code ?? "a signal"}${word ? `: ${word}` : ""}) — sign in again`;
}

export async function codexHolds(options: { launch: Launcher; codex: string; folder: string }): Promise<State> {
  const { launch, codex, folder } = options;
  const file = credentialsFile(folder);
  if (!existsSync(file)) return { holds: false, reason: `the station is not signed in to Codex (no ${file}) — sign in` };
  const opened = openToOthers(file, "it is the station's Codex sign-in");
  if (opened !== null) return { holds: false, reason: `${file} ${opened}` };
  const status = await launch(codex, ["login", "status"], { CODEX_HOME: folder });
  if (status.code === 127) return { holds: false, reason: `\`${codex}\` does not start under the station's account` };
  return status.code === 0 ? { holds: true } : { holds: false, reason: tellRefusal(status.output, status.code) };
}

export class SignInNotDone extends Error {
  override name = "SignInNotDone";
}

export async function signInToCodex(options: { launch: Launcher; codex: string; folder: string; key?: string; say: (line: string) => void }): Promise<void> {
  const { launch, codex, folder, key, say } = options;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  const already = await codexHolds({ launch, codex, folder });
  if (already.holds) return say("Codex sign-in already holds: nothing to redo");
  say(key ? "Codex sign-in with an OpenAI key" : "Codex sign-in with the ChatGPT subscription — open the link `codex login` gives, and sign in");
  const env = { CODEX_HOME: folder };
  const launches = key ? await launch(codex, ["login", "--with-api-key"], env, `${key}\n`) : await launch(codex, ["login", "--device-auth"], env);
  if (launches.code === 127) throw new SignInNotDone(`\`${codex}\` does not start under the station's account`);
  if (launches.code !== 0) throw new SignInNotDone(`${tellRefusal(launches.output, launches.code).replace(/ — sign in again$/, "")} — nothing is cooked on Codex until it holds; run the step again`);
  const file = credentialsFile(folder);
  if (existsSync(file)) chmodSync(file, 0o600);
  const state = await codexHolds({ launch, codex, folder });
  if (!state.holds) throw new SignInNotDone(`${state.reason} — nothing is cooked on Codex until it holds`);
  say(`Codex sign-in done: the credential is in ${file}, readable by the station's account only`);
}
