// Les identifiants de Claude dans ce qu'un cook livre et dans ce qu'il dit : leur forme est masquée dans tout texte que le runtime garde ou publie.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { MASKED_TOKEN, maskCredentials, holdToken } from "../src/relay/credentials.ts";

// Un jeu d'essai fabriqué, et assemblé ici : la forme n'est écrite en clair
// nulle part dans ce dépôt, qui passe lui aussi par ce contrôle.
const jeton = (type: string, longueur = 90) => ["sk", "ant", `${type}01`, "A".repeat(longueur)].join("-");
const ACCES = jeton("oat");
const RENOUVELLEMENT = jeton("ort");
const CLE_STRUCTURE = ["claude", "Ai", "Oauth"].join("");
const structure = (acces: string) => JSON.stringify({ [CLE_STRUCTURE]: { accessToken: acces, refreshToken: "un-autre-jeton-fabrique-de-toutes-pieces", expiresAt: 1 } });

describe("le code qui lit les identifiants", () => {
  test("le contrôle ne lit rien : il n'importe aucun module, et ne connaît que le texte qu'on lui donne", () => {
    const source = readFileSync(join(import.meta.dirname, "../src/relay/credentials.ts"), "utf8");
    assert.equal(/\bimport\b|\brequire\b|process\.|\bHOME\b/.test(source.replace(/^\s*\/\/.*$/gm, "")), false);
  });
});

describe("la forme des identifiants de Claude dans un texte gardé ou publié", () => {
  test("un texte sans jeton est rendu tel quel", () => {
    const texte = "J'ai ajouté `travail.txt`, et lu `.credentials.json` sans rien en citer.";
    assert.deepEqual(maskCredentials(texte), { texte, masques: 0 });
    assert.deepEqual(maskCredentials(""), { texte: "", masques: 0 });
  });

  test("chaque jeton laisse sa place, et seulement lui : le reste du texte se lit comme avant", () => {
    const texte = `Deux jetons : ${ACCES}, puis « ${RENOUVELLEMENT} » — et la suite du compte-rendu.\nUne clé d'API : ${jeton("api")}.`;
    assert.deepEqual(maskCredentials(texte), {
      texte: `Deux jetons : ${MASKED_TOKEN}, puis « ${MASKED_TOKEN} » — et la suite du compte-rendu.\nUne clé d'API : ${MASKED_TOKEN}.`,
      masques: 3,
    });
  });

  test("un exemple tronqué n'est pas un jeton : il reste lisible", () => {
    const texte = `Un exemple : ${jeton("oat", 39)}, ou sk-ant-oat01-<jeton>.`;
    assert.deepEqual(maskCredentials(texte), { texte, masques: 0 });
  });

  test("la structure du fichier perd ses deux jetons, quelle que soit leur forme, et garde le reste", () => {
    const fichier = JSON.stringify({ [CLE_STRUCTURE]: { accessToken: "un-jeton-d-une-forme-inconnue", refreshToken: "un-autre-jeton-fabrique-de-toutes-pieces", expiresAt: 1 }, autre: "une-valeur-longue-qui-n-est-pas-un-jeton" });
    assert.deepEqual(maskCredentials(fichier), {
      texte: JSON.stringify({ [CLE_STRUCTURE]: { accessToken: MASKED_TOKEN, refreshToken: MASKED_TOKEN, expiresAt: 1 }, autre: "une-valeur-longue-qui-n-est-pas-un-jeton" }),
      masques: 2,
    });
    // Un jeton `sk-ant-…` dans la structure ne se compte qu'une fois.
    assert.equal(maskCredentials(structure(ACCES)).masques, 2);
    assert.equal(maskCredentials(structure(ACCES)).texte.includes(ACCES), false);
  });

  test("une ligne de flux JSON reste une ligne de flux JSON, guillemets échappés compris", () => {
    const ligne = JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: JSON.stringify({ sortie: structure(ACCES) }) }] } });
    const masquee = maskCredentials(ligne);
    assert.equal(masquee.masques, 2);
    const lue = JSON.parse(masquee.texte).message.content[0].content;
    assert.equal(JSON.parse(JSON.parse(lue).sortie)[CLE_STRUCTURE].refreshToken, MASKED_TOKEN);
    assert.equal(masquee.texte.includes("fabrique"), false);
  });

  test("un texte déjà masqué ne l'est pas une seconde fois", () => {
    const { texte } = maskCredentials(`${ACCES} et ${structure("un-jeton-d-une-forme-inconnue")}`);
    assert.deepEqual(maskCredentials(texte), { texte, masques: 0 });
  });
});

// Ce module ne garde que ce qu'on lui remet : chaque test retient sa propre valeur.
describe("la valeur d'un jeton retenu dans un texte gardé ou publié", () => {
  test("une valeur retenue est masquée quelle que soit sa forme, et comptée", () => {
    const valeur = "jeton/longue+duree=sans-la-forme-sk-ant";
    assert.deepEqual(maskCredentials(`avant ${valeur} après`), { texte: `avant ${valeur} après`, masques: 0 });
    holdToken(` ${valeur}\n`);
    assert.deepEqual(maskCredentials(`avant ${valeur} après, et ${valeur}`), { texte: `avant ${MASKED_TOKEN} après, et ${MASKED_TOKEN}`, masques: 2 });
  });

  test("une valeur retenue est masquée aussi telle qu'un flux JSON la cite, et le flux reste du JSON", () => {
    const valeur = 'un"jeton\\echappe-pour-le-test';
    holdToken(valeur);
    const ligne = JSON.stringify({ type: "user", content: `CLAUDE_CODE_OAUTH_TOKEN=${valeur}` });
    const masquee = maskCredentials(ligne);
    assert.equal(masquee.masques, 1);
    assert.equal(JSON.parse(masquee.texte).content, `CLAUDE_CODE_OAUTH_TOKEN=${MASKED_TOKEN}`);
  });

  test("une valeur retenue de la forme `sk-ant-…` ne se compte qu'une fois", () => {
    const valeur = `sk-ant-oat01-${"r".repeat(60)}`;
    holdToken(valeur);
    assert.deepEqual(maskCredentials(`le jeton : ${valeur}.`), { texte: `le jeton : ${MASKED_TOKEN}.`, masques: 1 });
  });

  test("une valeur absente ou trop courte n'est pas retenue : elle rongerait les comptes-rendus", () => {
    holdToken(undefined);
    holdToken("");
    holdToken("court");
    assert.deepEqual(maskCredentials("un texte court, sans rien"), { texte: "un texte court, sans rien", masques: 0 });
  });
});
