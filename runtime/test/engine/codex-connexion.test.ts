// The station's Codex sign-in, played against a fake `codex` (#5864): the credential is kept for the service account only, a
// refused or expired sign-in is said in plain words, and the sign-in names nothing of Claude.
import assert from "node:assert/strict";
import { chmodSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { spawnSync } from "node:child_process";
import { codexTient, connecterCodex, ConnexionNonFaite, fichierDesIdentifiants, type Lanceur } from "../../src/engine/codex/connexion.ts";
import { repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

const RAISON = "plays a fake `codex` shell script and checks POSIX file modes";
const CLE = ["sk", "proj", "AbCdEfGhIjKlMnOp"].join("-");

// A fake `codex`: `login` writes auth.json (with a loose mode, as a CLI may), `login status` reads it. `etat` plays the server.
function installation(t: TestContext, etat: "ok" | "expire" | "refuse" = "ok") {
  const racine = repertoireTemporaire(t);
  const codex = join(racine, "codex");
  writeFileSync(codex, [
    "#!/bin/sh",
    'f="$CODEX_HOME/auth.json"',
    'case "$1 $2" in',
    '  "login status") [ -f "$f" ] || { echo "Not logged in" >&2; exit 1; }',
    `    case "${etat}" in expire) echo "token expired" >&2; exit 1;; refuse) echo "401 Unauthorized" >&2; exit 1;; esac; echo "Logged in"; exit 0;;`,
    '  "login --with-api-key") read key; umask 022; printf \'{"OPENAI_API_KEY":"%s"}\' "$key" > "$f";;',
    '  "login --device-auth") echo "Open https://auth.example/device" >&2; umask 022; echo \'{"tokens":{}}\' > "$f";;',
    '  *) exit 99;;', "esac", ""].join("\n"));
  chmodSync(codex, 0o755);
  const lancer: Lanceur = async (commande, args, env, entree) => {
    const r = spawnSync(commande, args, { env: { ...process.env, ...env }, input: entree ?? "", encoding: "utf8" });
    return { code: r.status, sortie: `${r.stdout}${r.stderr}` };
  };
  return { codex, dossier: join(racine, "etc", "codex"), lancer, dit: [] as string[] };
}

test("a station with no Claude account signs in to Codex with a key, and the credential is the service account's only", { skip: posixOnly(RAISON) }, async (t) => {
  const m = installation(t);
  await connecterCodex({ ...m, cle: CLE, dire: (l) => m.dit.push(l) });
  const fichier = fichierDesIdentifiants(m.dossier);
  assert.match(readFileSync(fichier, "utf8"), /OPENAI_API_KEY/);
  assert.equal(statSync(fichier).mode & 0o777, 0o600);
  assert.equal(statSync(m.dossier).mode & 0o777, 0o700);
  assert.deepEqual(await codexTient(m), { tient: true });
  assert.doesNotMatch(m.dit.join("\n"), /AbCdEf/);
});

test("the ChatGPT subscription signs in through the device flow, and a sign-in that already holds is not redone", { skip: posixOnly(RAISON) }, async (t) => {
  const m = installation(t);
  await connecterCodex({ ...m, dire: (l) => m.dit.push(l) });
  assert.equal(statSync(fichierDesIdentifiants(m.dossier)).mode & 0o777, 0o600);
  await connecterCodex({ ...m, dire: (l) => m.dit.push(l) });
  assert.match(m.dit.at(-1) as string, /already holds/);
});

test("an expired sign-in is said in plain words, and so is a refused one; neither holds", { skip: posixOnly(RAISON) }, async (t) => {
  for (const [etat, mots] of [["expire", /has expired — sign in again/], ["refuse", /OpenAI refused the Codex sign-in/]] as const) {
    const m = installation(t, etat);
    mkdirSync(m.dossier, { recursive: true });
    writeFileSync(fichierDesIdentifiants(m.dossier), "{}", { mode: 0o600 });
    const e = await codexTient(m);
    assert.equal(e.tient, false);
    assert.match(e.tient ? "" : e.pourquoi, mots);
    await assert.rejects(connecterCodex({ ...m, cle: CLE, dire: () => {} }), (erreur) => erreur instanceof ConnexionNonFaite && mots.test(erreur.message) && /nothing is cooked on Codex until it holds/.test(erreur.message));
  }
});

test("no credential, or one open to others, does not hold", { skip: posixOnly(RAISON) }, async (t) => {
  const m = installation(t);
  const sans = await codexTient(m);
  assert.equal(sans.tient, false);
  mkdirSync(m.dossier, { recursive: true });
  writeFileSync(fichierDesIdentifiants(m.dossier), "{}", { mode: 0o644 });
  chmodSync(fichierDesIdentifiants(m.dossier), 0o644);
  const ouvert = await codexTient(m);
  assert.equal(ouvert.tient, false);
  assert.match(ouvert.tient ? "" : ouvert.pourquoi, /chmod 600/);
});

test("the Codex sign-in names no Claude flag or token", () => {
  const source = readFileSync(join(import.meta.dirname, "../../src/engine/codex/connexion.ts"), "utf8");
  assert.doesNotMatch(source, /CLAUDE_CODE_OAUTH_TOKEN|BRIGADE_CLAUDE_TOKEN_FILE|ANTHROPIC_|setup-token|--permission-mode|--setting-sources|--output-format|engine\/claude/);
});
