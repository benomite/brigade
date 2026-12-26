// The station's sign-in to Codex (#5864), the counterpart of the Max sign-in of `connexion-max/`: a ChatGPT subscription (the
// device flow of `codex login`) or an OpenAI key (`codex login --with-api-key`, the key on the CLI's input). `codex` keeps its
// credential in `<CODEX_HOME>/auth.json`; the station's CODEX_HOME is a folder of its own (`BRIGADE_CODEX_HOME`), outside the
// state and the clone, and the file is readable by the service account only (chmod 600), the folder too.
//
// `codexHolds` says whether the sign-in holds, in plain words when it does not; the Codex adapter calls it before it starts an
// agent, and starts none while it answers `holds: false`. Commands run through `launch`, injectable: the tests play a fake `codex`.
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { openToOthers } from "../../shared/index.ts";

export const CODEX_HOME_VARIABLE = "BRIGADE_CODEX_HOME";
export const credentialsFile = (folder: string) => join(folder, "auth.json");

export type Launch = { code: number | null; output: string };
export type Launcher = (commande: string, args: string[], env: Record<string, string>, entree?: string) => Promise<Launch>;
export type State = { holds: true } | { holds: false; reason: string };

// What the CLI's own words say, in ours.
function direLeRefus(output: string, code: number | null): string {
  const mot = output.trim().split("\n").findLast((ligne) => ligne.trim() !== "")?.trim() ?? "";
  if (/expired|expir/i.test(output)) return "the Codex sign-in has expired — sign in again";
  if (/not logged in|logged out|no credential/i.test(output)) return "the station is not signed in to Codex — sign in";
  if (/401|403|unauthori[sz]ed|invalid|refused|denied|revoked|forbidden/i.test(output)) return "OpenAI refused the Codex sign-in (the subscription or the key is not accepted) — sign in again";
  return `the Codex sign-in does not hold (\`codex login status\` gave ${code ?? "a signal"}${mot ? `: ${mot}` : ""}) — sign in again`;
}

// Whether the sign-in holds: the credential file is there and closed to others, and Codex itself accepts it.
export async function codexHolds(options: { launch: Launcher; codex: string; folder: string }): Promise<State> {
  const { launch, codex, folder } = options;
  const fichier = credentialsFile(folder);
  if (!existsSync(fichier)) return { holds: false, reason: `the station is not signed in to Codex (no ${fichier}) — sign in` };
  const ouvert = openToOthers(fichier, "it is the station's Codex sign-in");
  if (ouvert !== null) return { holds: false, reason: `${fichier} ${ouvert}` };
  const statut = await launch(codex, ["login", "status"], { CODEX_HOME: folder });
  if (statut.code === 127) return { holds: false, reason: `\`${codex}\` does not start under the station's account` };
  return statut.code === 0 ? { holds: true } : { holds: false, reason: direLeRefus(statut.output, statut.code) };
}

export class SignInNotDone extends Error {
  override name = "SignInNotDone";
}

// Signs in, with the OpenAI `key` when one is given and with the ChatGPT subscription otherwise; ends only when the sign-in holds.
export async function signInToCodex(options: { launch: Launcher; codex: string; folder: string; key?: string; say: (ligne: string) => void }): Promise<void> {
  const { launch, codex, folder, key, say } = options;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  const deja = await codexHolds({ launch, codex, folder });
  if (deja.holds) return say("Codex sign-in already holds: nothing to redo");
  say(key ? "Codex sign-in with an OpenAI key" : "Codex sign-in with the ChatGPT subscription — open the link `codex login` gives, and sign in");
  const env = { CODEX_HOME: folder };
  const lance = key ? await launch(codex, ["login", "--with-api-key"], env, `${key}\n`) : await launch(codex, ["login", "--device-auth"], env);
  if (lance.code === 127) throw new SignInNotDone(`\`${codex}\` does not start under the station's account`);
  if (lance.code !== 0) throw new SignInNotDone(`${direLeRefus(lance.output, lance.code).replace(/ — sign in again$/, "")} — nothing is cooked on Codex until it holds; run the step again`);
  const fichier = credentialsFile(folder);
  if (existsSync(fichier)) chmodSync(fichier, 0o600);
  const etat = await codexHolds({ launch, codex, folder });
  if (!etat.holds) throw new SignInNotDone(`${etat.reason} — nothing is cooked on Codex until it holds`);
  say(`Codex sign-in done: the credential is in ${fichier}, readable by the station's account only`);
}
