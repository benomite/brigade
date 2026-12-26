// Le jeton longue durée de la connexion Max : où le runtime le lit, et à qui
// il le remet.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { format } from "node:util";
import { JETON_MASQUE, masquerIdentifiants } from "../src/relay/identifiants.ts";
import { environnementClaude, FICHIER_DU_JETON, masquerLaConsole, VARIABLE_DU_JETON } from "../src/engine/claude/token.ts";
import { ecrireSecret } from "./aides/droits.ts";
import { repertoireTemporaire } from "./outils.ts";

const JETON = "sk-ant-oat01-un-jeton-fabrique-pour-le-test";

// Une machine : l'état et le clone du projet, et le fichier du jeton à côté.
function machine(t: TestContext, contenu: string | null = `${JETON}\n`) {
  const racine = repertoireTemporaire(t);
  const lieux = { repertoireEtat: join(racine, "etat"), clone: join(racine, "depot") };
  mkdirSync(lieux.repertoireEtat);
  mkdirSync(lieux.clone);
  const fichier = join(racine, "jeton-claude");
  if (contenu !== null) ecrireSecret(fichier, contenu);
  return { racine, lieux, fichier };
}

test("un `claude` lancé reçoit le jeton du fichier dans CLAUDE_CODE_OAUTH_TOKEN, relu à chaque lancement", (t) => {
  const { fichier } = machine(t);
  const env = { [FICHIER_DU_JETON]: fichier };
  const base = { PATH: "/usr/bin", HOME: "/home/brigade" };

  assert.deepEqual(environnementClaude(base, env), { ...base, CLAUDE_CODE_OAUTH_TOKEN: JETON });
  // `base` n'est pas touché : ce que la station garde du setup ne le porte pas.
  assert.deepEqual(base, { PATH: "/usr/bin", HOME: "/home/brigade" });

  writeFileSync(fichier, "sk-ant-oat01-le-jeton-suivant\n", { mode: 0o600 });
  assert.equal(environnementClaude(base, env).CLAUDE_CODE_OAUTH_TOKEN, "sk-ant-oat01-le-jeton-suivant");
});

test("seul l'emplacement fournit le jeton : un CLAUDE_CODE_OAUTH_TOKEN venu d'ailleurs est remplacé, ou retiré", (t) => {
  const { fichier } = machine(t);
  const base = { PATH: "/usr/bin", CLAUDE_CODE_OAUTH_TOKEN: "exporte-par-un-setup" };

  assert.equal(environnementClaude(base, { [FICHIER_DU_JETON]: fichier }).CLAUDE_CODE_OAUTH_TOKEN, JETON);
  assert.deepEqual(environnementClaude(base, {}), { PATH: "/usr/bin" });
  assert.deepEqual(environnementClaude(base, { CLAUDE_CODE_OAUTH_TOKEN: "pose-dans-le-runtime" }), { PATH: "/usr/bin" });
});

test("sans jeton lisible au moment du lancement, `claude` part sur la connexion du compte, sans rien qui plante", (t) => {
  const { fichier } = machine(t);
  const base = { PATH: "/usr/bin" };
  rmSync(fichier);
  assert.deepEqual(environnementClaude(base, { [FICHIER_DU_JETON]: fichier }), base);
  writeFileSync(fichier, "", { mode: 0o600 });
  assert.deepEqual(environnementClaude(base, { [FICHIER_DU_JETON]: fichier }), base);
});

// Une valeur que rien ne reconnaît à sa forme : seul ce que le runtime a lu la masque.
const SANS_FORME = "jeton-de-la-machine-sans-la-forme-connue";

test("le jeton lu dans le fichier est masqué par sa valeur, même sans la forme `sk-ant-…` — et celui qui le remplace aussi", (t) => {
  const { fichier } = machine(t, `${SANS_FORME}-1\n`);
  const dit = (n: number) => `le cook a lu ${SANS_FORME}-${n} dans son environnement`;
  assert.equal(masquerIdentifiants(dit(1)).masques, 0);

  environnementClaude({}, { [FICHIER_DU_JETON]: fichier });
  assert.deepEqual(masquerIdentifiants(dit(1)), { texte: `le cook a lu ${JETON_MASQUE} dans son environnement`, masques: 1 });

  writeFileSync(fichier, `${SANS_FORME}-2\n`, { mode: 0o600 });
  environnementClaude({}, { [FICHIER_DU_JETON]: fichier });
  assert.equal(masquerIdentifiants(dit(2)).texte, `le cook a lu ${JETON_MASQUE} dans son environnement`);
  // L'ancien reste masqué : un jeton remplacé n'est pas pour autant public.
  assert.equal(masquerIdentifiants(dit(1)).texte.includes(SANS_FORME), false);
});

test("un CLAUDE_CODE_OAUTH_TOKEN transmis à personne est masqué quand même : celui du runtime, celui qu'un setup exporte", () => {
  const duRuntime = `${SANS_FORME}-du-runtime`;
  const duSetup = `${SANS_FORME}-d-un-setup`;
  environnementClaude({}, { [VARIABLE_DU_JETON]: duRuntime });
  environnementClaude({ [VARIABLE_DU_JETON]: duSetup }, {});
  assert.deepEqual(masquerIdentifiants(`${duRuntime} / ${duSetup}`), { texte: `${JETON_MASQUE} / ${JETON_MASQUE}`, masques: 2 });
});

test("ce que le runtime écrit sur sa sortie — journald — passe par le masque, erreurs comprises", (t) => {
  const { fichier } = machine(t, `${SANS_FORME}-console\n`);
  environnementClaude({}, { [FICHIER_DU_JETON]: fichier });
  const ecrit: string[] = [];
  // Une console qui met en forme comme la vraie.
  const brut = (...valeurs: unknown[]) => void ecrit.push(format(...valeurs));
  const sortie = { log: brut, info: brut, warn: brut, error: brut };
  masquerLaConsole(sortie);

  sortie.log(`brigade : jeton ${SANS_FORME}-console`);
  sortie.error("brigade : %s, 100 %%", `${SANS_FORME}-console`);
  sortie.warn(Object.assign(new Error(`gh a dit ${SANS_FORME}-console`), { stderr: `${SANS_FORME}-console` }));
  sortie.info({ env: { CLAUDE_CODE_OAUTH_TOKEN: `${SANS_FORME}-console` } });

  assert.equal(ecrit.length, 4);
  assert.equal(ecrit.some((ligne) => ligne.includes(SANS_FORME)), false);
  assert.equal(ecrit[0], `brigade : jeton ${JETON_MASQUE}`);
  assert.equal(ecrit[1], `brigade : ${JETON_MASQUE}, 100 %`);
  assert.match(ecrit[2] ?? "", new RegExp(`gh a dit \\[jeton Claude masqué\\][\\s\\S]*stderr`));
});
