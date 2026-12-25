// Crée la clé de release de l'app Android et la pose en secrets de la CI, en un geste, une fois pour
// toutes : chaque APK publié (publier-app.yml, job `android`) est ensuite signé par elle, et Android
// installe chaque release par-dessus la précédente, connexion à GitHub et projets gardés.
//
//   node app/packaging/android-key.ts                         pour le dépôt du dossier courant (gh)
//   node app/packaging/android-key.ts --repo <owner/name>
//   node app/packaging/android-key.ts --garder <dossier>      où garder la copie (~/.brigade/android-release-key)
//
// Il lance `keytool` (du JDK) : une clé RSA de 4096 bits, au magasin PKCS12, d'alias `brigade`, dont
// le mot de passe (celui du magasin et de la clé) est tiré au hasard. Puis `gh secret set` pose
// ANDROID_KEYSTORE (le magasin en base64) et ANDROID_KEYSTORE_PASSWORD. Le mot de passe ne passe
// jamais sur une ligne de commande. Une copie du magasin et de son mot de passe reste dans `--garder`,
// hors du dépôt : elle seule refait les secrets si on les perd.
//
// Il refuse, sans rien créer, si le dépôt a déjà ANDROID_KEYSTORE : une autre clé obligerait chaque
// téléphone à désinstaller l'app une fois de plus.
//
// Codes de sortie : 0 posée, 1 un outil a échoué, 2 refus (option invalide, outil absent, clé déjà là).
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Arret } from "./construire.ts";

export const SECRET_CLE = "ANDROID_KEYSTORE";
export const SECRET_MOT_DE_PASSE = "ANDROID_KEYSTORE_PASSWORD";
// L'alias que la CI passe à Gradle (BRIGADE_KEY_ALIAS) : il n'est pas secret.
export const ALIAS = "brigade";

const refuser = (motif: string): never => {
  throw new Arret(motif, 2);
};
const echouer = (motif: string): never => {
  throw new Arret(motif, 1);
};

type Lance = { status: number | null; stdout: string; stderr: string; error?: Error };
const lancer = (commande: string, args: readonly string[], options: { input?: string; env?: NodeJS.ProcessEnv } = {}): Lance =>
  spawnSync(commande, args, { encoding: "utf8", input: options.input, env: options.env ?? process.env });

function principal(): void {
  let options: { repo?: string; garder?: string };
  try {
    options = parseArgs({ options: { repo: { type: "string" }, garder: { type: "string" } }, strict: true }).values;
  } catch (erreur) {
    return refuser(`${erreur instanceof Error ? erreur.message : String(erreur)} — usage: android-key.ts [--repo <owner/name>] [--garder <folder>]`);
  }
  const depot = options.repo === undefined ? [] : ["--repo", options.repo];
  const garder = resolve(options.garder ?? join(homedir(), ".brigade", "android-release-key"));
  const magasin = join(garder, "brigade-release.p12");
  const motDePasse = join(garder, "password.txt");

  if (lancer("keytool", ["-help"]).error !== undefined) refuser("`keytool` is not found: it comes with a JDK — install a JDK 21 and put its bin/ on the PATH");
  const secrets = lancer("gh", ["secret", "list", ...depot]);
  if (secrets.error !== undefined) refuser("`gh` is not found: install the GitHub CLI and sign in (`gh auth login`)");
  if (secrets.status !== 0) refuser(`gh cannot list the repository's secrets (${secrets.stderr.trim()}) — sign in with \`gh auth login\` as an admin of the repository`);
  if (secrets.stdout.split("\n").some((ligne) => ligne.split(/\s/)[0] === SECRET_CLE))
    refuser(`the repository already has ${SECRET_CLE}: its key signs the published APKs, and another key would make every phone uninstall the app once more. Nothing was created`);
  if (existsSync(magasin)) refuser(`${magasin} already exists: it may be the release key — set the secrets from it, or move it away. Nothing was created`);

  const mot = randomBytes(24).toString("base64url");
  mkdirSync(garder, { recursive: true, mode: 0o700 });
  const cree = lancer(
    "keytool",
    ["-genkeypair", "-keystore", magasin, "-storetype", "PKCS12", "-alias", ALIAS, "-keyalg", "RSA", "-keysize", "4096", "-validity", "10000", "-dname", "CN=Brigade", "-storepass:env", "BRIGADE_MOT", "-keypass:env", "BRIGADE_MOT", "-noprompt"],
    { env: { ...process.env, BRIGADE_MOT: mot } },
  );
  if (cree.status !== 0 || !existsSync(magasin)) {
    rmSync(magasin, { force: true });
    echouer(`keytool could not create the key (${(cree.stderr || cree.stdout).trim()})`);
  }
  writeFileSync(motDePasse, `${mot}\n`, { mode: 0o600 });

  for (const [nom, valeur] of [[SECRET_CLE, readFileSync(magasin).toString("base64")], [SECRET_MOT_DE_PASSE, mot]] as const) {
    const pose = lancer("gh", ["secret", "set", nom, ...depot], { input: valeur });
    if (pose.status !== 0) echouer(`gh could not set the secret ${nom} (${pose.stderr.trim()}) — the key is kept in ${garder}: set it from there (app/packaging/README.md, « La clé de release »)`);
  }
  console.log(`brigade: the Android release key is set — secrets ${SECRET_CLE} and ${SECRET_MOT_DE_PASSE}; a copy is kept in ${garder} (keep it safe and out of any repository: only it can set the secrets again)`);
}

if (import.meta.main) {
  try {
    principal();
  } catch (erreur) {
    if (!(erreur instanceof Arret)) throw erreur;
    console.error(`brigade: Android release key not set — ${erreur.message}`);
    process.exit(erreur.code);
  }
}
