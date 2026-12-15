// The station's sign-in to Codex (#5864), the counterpart of the Max sign-in of `connexion-max/`: a ChatGPT subscription (the
// device flow of `codex login`) or an OpenAI key (`codex login --with-api-key`, the key on the CLI's input). `codex` keeps its
// credential in `<CODEX_HOME>/auth.json`; the station's CODEX_HOME is a folder of its own (`BRIGADE_CODEX_HOME`), outside the
// state and the clone, and the file is readable by the service account only (chmod 600), the folder too.
//
// `codexTient` says whether the sign-in holds, in plain words when it does not; the Codex adapter calls it before it starts an
// agent, and starts none while it answers `tient: false`. Commands run through `lancer`, injectable: the tests play a fake `codex`.
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ouvertADAutres } from "../../droits.ts";

export const VARIABLE_DU_DOSSIER = "BRIGADE_CODEX_HOME";
export const fichierDesIdentifiants = (dossier: string) => join(dossier, "auth.json");

export type Lancement = { code: number | null; sortie: string };
export type Lanceur = (commande: string, args: string[], env: Record<string, string>, entree?: string) => Promise<Lancement>;
export type Etat = { tient: true } | { tient: false; pourquoi: string };

// What the CLI's own words say, in ours.
function direLeRefus(sortie: string, code: number | null): string {
  const mot = sortie.trim().split("\n").findLast((ligne) => ligne.trim() !== "")?.trim() ?? "";
  if (/expired|expir/i.test(sortie)) return "the Codex sign-in has expired — sign in again";
  if (/not logged in|logged out|no credential/i.test(sortie)) return "the station is not signed in to Codex — sign in";
  if (/401|403|unauthori[sz]ed|invalid|refused|denied|revoked|forbidden/i.test(sortie)) return "OpenAI refused the Codex sign-in (the subscription or the key is not accepted) — sign in again";
  return `the Codex sign-in does not hold (\`codex login status\` gave ${code ?? "a signal"}${mot ? `: ${mot}` : ""}) — sign in again`;
}

// Whether the sign-in holds: the credential file is there and closed to others, and Codex itself accepts it.
export async function codexTient(options: { lancer: Lanceur; codex: string; dossier: string }): Promise<Etat> {
  const { lancer, codex, dossier } = options;
  const fichier = fichierDesIdentifiants(dossier);
  if (!existsSync(fichier)) return { tient: false, pourquoi: `the station is not signed in to Codex (no ${fichier}) — sign in` };
  const ouvert = ouvertADAutres(fichier, "it is the station's Codex sign-in");
  if (ouvert !== null) return { tient: false, pourquoi: `${fichier} ${ouvert}` };
  const statut = await lancer(codex, ["login", "status"], { CODEX_HOME: dossier });
  if (statut.code === 127) return { tient: false, pourquoi: `\`${codex}\` does not start under the station's account` };
  return statut.code === 0 ? { tient: true } : { tient: false, pourquoi: direLeRefus(statut.sortie, statut.code) };
}

export class ConnexionNonFaite extends Error {
  override name = "ConnexionNonFaite";
}

// Signs in, with the OpenAI `cle` when one is given and with the ChatGPT subscription otherwise; ends only when the sign-in holds.
export async function connecterCodex(options: { lancer: Lanceur; codex: string; dossier: string; cle?: string; dire: (ligne: string) => void }): Promise<void> {
  const { lancer, codex, dossier, cle, dire } = options;
  mkdirSync(dossier, { recursive: true, mode: 0o700 });
  chmodSync(dossier, 0o700);
  const deja = await codexTient({ lancer, codex, dossier });
  if (deja.tient) return dire("Codex sign-in already holds: nothing to redo");
  dire(cle ? "Codex sign-in with an OpenAI key" : "Codex sign-in with the ChatGPT subscription — open the link `codex login` gives, and sign in");
  const env = { CODEX_HOME: dossier };
  const lance = cle ? await lancer(codex, ["login", "--with-api-key"], env, `${cle}\n`) : await lancer(codex, ["login", "--device-auth"], env);
  if (lance.code === 127) throw new ConnexionNonFaite(`\`${codex}\` does not start under the station's account`);
  if (lance.code !== 0) throw new ConnexionNonFaite(`${direLeRefus(lance.sortie, lance.code).replace(/ — sign in again$/, "")} — nothing is cooked on Codex until it holds; run the step again`);
  const fichier = fichierDesIdentifiants(dossier);
  if (existsSync(fichier)) chmodSync(fichier, 0o600);
  const etat = await codexTient({ lancer, codex, dossier });
  if (!etat.tient) throw new ConnexionNonFaite(`${etat.pourquoi} — nothing is cooked on Codex until it holds`);
  dire(`Codex sign-in done: the credential is in ${fichier}, readable by the station's account only`);
}
