// La clé de release de l'app Android (#6393) : une seule, celle des secrets de la CI, que crée une
// commande (app/packaging/android-key.ts) ; sans elle, `android.ts --release` refuse au lieu de signer
// d'une clé jetable, et le job `android` de publier-app ne publie que l'APK signé d'elle.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { CLE_DE_RELEASE, verifierCleDeRelease } from "../../packaging/android.ts";
import { ALIAS, SECRET_CLE, SECRET_MOT_DE_PASSE, trouverKeytool, type Machine } from "../../packaging/android-key.ts";
import { APP, Arret } from "../../packaging/construire.ts";
import { CACHE_OF_COMPILATION } from "../helpers/cache-of-compilation.ts";
import { WITHOUT_POSIX } from "../helpers/posix.ts";

const ANDROID_TS = join(APP, "packaging", "android.ts");
const KEY_TS = join(APP, "packaging", "android-key.ts");
const README = readFileSync(join(APP, "packaging", "README.md"), "utf8");
const WORKFLOW = readFileSync(join(APP, "..", ".github", "workflows", "publier-app.yml"), "utf8");

function folder(t: TestContext): string {
  const created = mkdtempSync(join(tmpdir(), "brigade-android-key-"));
  t.after(() => rmSync(created, { recursive: true, force: true }));
  return created;
}

test("sans la clé de release, `android.ts --release` refuse (code 2) avant tout, en disant quelle commande la crée", (t) => {
  const here = folder(t);
  const output = join(here, "construit");
  // Ni JDK ni SDK : le refus de la clé vient avant les prérequis.
  const done = spawnSync(process.execPath, [ANDROID_TS, "--release", "--sortie", output], { encoding: "utf8", env: { PATH: join(here, "rien"), HOME: here, ...CACHE_OF_COMPILATION } });
  assert.equal(done.status, 2, done.stderr);
  assert.match(done.stderr, /^brigade: APK not built — the release key is missing: BRIGADE_KEYSTORE_FILE, BRIGADE_KEYSTORE_PASSWORD, BRIGADE_KEY_ALIAS, BRIGADE_KEY_PASSWORD are not set/);
  assert.match(done.stderr, /never a throwaway one/);
  assert.match(done.stderr, /node app\/packaging\/android-key\.ts/);
  assert.doesNotMatch(done.stderr, /missing prerequisite/);
  assert.equal(existsSync(output), false);
});

test("la clé de release : chaque variable manquante est nommée, et un magasin absent aussi", () => {
  const full = { BRIGADE_KEYSTORE_FILE: "/k.p12", BRIGADE_KEYSTORE_PASSWORD: "p", BRIGADE_KEY_ALIAS: "brigade", BRIGADE_KEY_PASSWORD: "p" };
  const refusal = (env: NodeJS.ProcessEnv, paths: string[]) => {
    try {
      verifierCleDeRelease({ env, existe: (path) => paths.includes(path) });
    } catch (error) {
      assert.ok(error instanceof Arret);
      assert.equal(error.code, 2);
      return error.message;
    }
    return undefined;
  };
  assert.equal(refusal(full, ["/k.p12"]), undefined);
  assert.deepEqual([...CLE_DE_RELEASE], Object.keys(full));
  assert.match(refusal({ ...full, BRIGADE_KEY_PASSWORD: "" }, ["/k.p12"]) ?? "", /BRIGADE_KEY_PASSWORD is not set/);
  assert.match(refusal(full, []) ?? "", /BRIGADE_KEYSTORE_FILE is \/k\.p12, which does not exist/);
});

// Un faux `keytool` qui écrit le magasin qu'on lui nomme, et un faux `gh` qui note chaque secret posé.
function tools(t: TestContext, secrets = "") {
  const here = folder(t);
  const bin = join(here, "bin");
  mkdirSync(bin);
  const log = join(here, "log");
  writeFileSync(join(bin, "keytool"), `#!/bin/sh\n[ "$1" = -help ] && exit 0\necho "keytool $* pass=$BRIGADE_MOT" >> "${log}"\nwhile [ $# -gt 0 ]; do [ "$1" = -keystore ] && printf 'magasin' > "$2"; shift; done\nexit 0\n`);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nif [ "$2" = list ]; then printf '%s' '${secrets}'; exit 0; fi\nprintf 'gh %s=' "$*" >> "${log}"\ncat >> "${log}"\necho >> "${log}"\n`);
  chmodSync(join(bin, "keytool"), 0o755);
  chmodSync(join(bin, "gh"), 0o755);
  const keep = join(here, "garde");
  const run = () => spawnSync(process.execPath, [KEY_TS, "--repo", "o/r", "--garder", keep], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin`, HOME: here, ...CACHE_OF_COMPILATION } });
  return { run, keep, log: () => (existsSync(log) ? readFileSync(log, "utf8") : "") };
}

test("une commande crée la clé et pose les deux secrets, le mot de passe hors de toute ligne de commande", { skip: WITHOUT_POSIX }, (t) => {
  const w = tools(t);
  const done = w.run();
  assert.equal(done.status, 0, done.stderr);
  const log = w.log();
  const password = readFileSync(join(w.keep, "password.txt"), "utf8").trim();
  assert.ok(password.length >= 24);
  assert.match(log, new RegExp(`keytool -genkeypair .*-storetype PKCS12 -alias ${ALIAS} .*-storepass:env BRIGADE_MOT -keypass:env BRIGADE_MOT .*pass=${password}`));
  assert.ok(!/keytool .*-storepass [^:]/.test(log), "the password never goes on a command line");
  assert.ok(log.includes(`gh secret set ${SECRET_CLE} --repo o/r=${Buffer.from("magasin").toString("base64")}\n`));
  assert.ok(log.includes(`gh secret set ${SECRET_MOT_DE_PASSE} --repo o/r=${password}\n`));
  assert.match(done.stdout, /the Android release key is set/);
});

test("le dépôt a déjà sa clé : la commande refuse sans rien créer, une autre clé ferait désinstaller l'app", { skip: WITHOUT_POSIX }, (t) => {
  const w = tools(t, `${SECRET_CLE}\t2026-12-26T10:00:00Z\n`);
  const done = w.run();
  assert.equal(done.status, 2);
  assert.match(done.stderr, /already has ANDROID_KEYSTORE.*uninstall/);
  assert.equal(w.log(), "");
  assert.equal(existsSync(join(w.keep, "brigade-release.p12")), false);
});

test("publier-app signe l'APK de la clé des secrets, sans clé jetable ni essai de plus quand elle manque", () => {
  const start = WORKFLOW.indexOf("\n  android:\n");
  const job = WORKFLOW.slice(start, WORKFLOW.indexOf("\n  publier:\n"));
  assert.match(job, /node app\/packaging\/android\.ts --release /);
  assert.doesNotMatch(job, /assembleDebug|android\.ts --version/);
  assert.match(job, new RegExp(`ANDROID_KEYSTORE: \\$\\{\\{ secrets\\.${SECRET_CLE} \\}\\}`));
  for (const variable of ["BRIGADE_KEYSTORE_PASSWORD", "BRIGADE_KEY_PASSWORD"]) assert.match(job, new RegExp(`${variable}: \\$\\{\\{ secrets\\.${SECRET_MOT_DE_PASSE} \\}\\}`));
  assert.match(job, new RegExp(`BRIGADE_KEY_ALIAS: ${ALIAS}\\n`));
  assert.match(job, /base64 -d > "\$RUNNER_TEMP\/brigade-release\.p12"/);
  assert.match(job, /\[ "\$statut" -ne 2 \] \|\| exit 2/, "a refusal (the key is missing) is not tried again");
});

test("le README dit la commande à lancer une fois, et la dernière désinstallation", () => {
  const section = README.slice(README.indexOf("## La clé de release"), README.indexOf("## Ce que porte"));
  assert.match(section, /```sh\nnode app\/packaging\/android-key\.ts/);
  assert.match(section, /ANDROID_KEYSTORE/);
  assert.match(section, /dernière désinstallation/i);
  assert.match(section, /Aucune release ne le demande après elle/);
});

// Une machine factice : `keytool` sur le PATH est un stub (sort 1), un JDK de Homebrew tourne.
const STUB = { status: 1, stdout: "", stderr: "Unable to locate a Java Runtime." };
const fake = (installed: string[], over: Partial<Machine> = {}): Machine => ({
  env: {},
  home: "/h",
  lancer: (commande) => (installed.includes(commande) ? { status: 0, stdout: "", stderr: "" } : commande === "keytool" ? STUB : { status: null, stdout: "", stderr: "", error: new Error("ENOENT") }),
  existe: (chemin) => installed.includes(chemin),
  lister: (dossier) => (dossier === "/opt/homebrew/opt" ? ["openjdk@21", "gh"] : []),
  ...over,
});

test("un keytool qui ne lance aucun Java compte pour absent ; un JDK installé hors du PATH est trouvé et nommé", () => {
  assert.deepEqual(trouverKeytool(fake(["keytool"])), { commande: "keytool", origine: "the PATH" });
  // Les chemins se construisent comme le script : `join` et `keytool.exe` sur Windows.
  const keytool = process.platform === "win32" ? "keytool.exe" : "keytool";
  const brew = join("/opt/homebrew/opt", "openjdk@21", "bin", keytool);
  assert.deepEqual(trouverKeytool(fake([brew])), { commande: brew, origine: "an installed JDK" });
  const home = join("/jvm", "bin", keytool);
  assert.equal(trouverKeytool(fake([home], { env: { JAVA_HOME: "/jvm" } }))?.commande, home);
  assert.equal(trouverKeytool(fake([])), undefined);
});

// Le script cherche aussi dans les dossiers du système : sur une machine qui a un vrai JDK, il le trouve (c'est le but), et ce test n'a rien à refuser.
const realJdk = (): boolean =>
  trouverKeytool({ env: process.env, home: homedir(), lancer: (c, a) => spawnSync(c, a, { encoding: "utf8" }), existe: existsSync, lister: (d) => { try { return readdirSync(d); } catch { return []; } } }) !== undefined;

test("sans JDK utilisable, la commande refuse avant de rien créer, en disant comment en installer un", { skip: WITHOUT_POSIX || realJdk() }, (t) => {
  const here = folder(t);
  const bin = join(here, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "keytool"), "#!/bin/sh\necho 'Unable to locate a Java Runtime.' >&2\nexit 1\n");
  chmodSync(join(bin, "keytool"), 0o755);
  const keep = join(here, "garde");
  const done = spawnSync(process.execPath, [KEY_TS, "--repo", "o/r", "--garder", keep], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin`, HOME: here, ...CACHE_OF_COMPILATION } });
  assert.equal(done.status, 2, done.stderr);
  assert.match(done.stderr, /no working `keytool`.*brew install openjdk@21.*apt install openjdk-21-jdk.*Nothing was created/);
  assert.equal(existsSync(keep), false);
});
