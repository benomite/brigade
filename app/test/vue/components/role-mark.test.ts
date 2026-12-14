// La marque d'un rôle d'agent (vue/components/role-mark, ticket 5723) : un seul module pour les cinq rôles, chacun sa forme
// et sa couleur, le mot du rôle en nom accessible et en survol ; aucune couleur de rôle ne ressemble à une couleur d'état.
// Les écrans qui les posent : les lignes d'activité de l'onglet Agents.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { AGENT_ROLES as COLORS, DISTINCT, HUMAN, STATES, gap } from "../../../src/colors.ts";
import { AGENT_ROLES, WORDS, roleMark } from "../../../src/vue/components/role-mark/role-mark.js";
import { Fake, tokensOf } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const VUE = join(import.meta.dirname, "../../../src/vue");
const css = readFileSync(join(VUE, "components/role-mark/role-mark.css"), "utf8");
const tokens = tokensOf(readFileSync(join(VUE, "tokens.css"), "utf8"));
const PAGE = tokens.get("--surface-page") ?? "";

describe("la marque d'un rôle", () => {
  test("cinq rôles, chacun son mot en nom accessible et en survol", () => {
    assert.deepEqual(AGENT_ROLES, ["manager", "cook", "pass", "supervisor", "closer"]);
    for (const role of AGENT_ROLES) {
      const mark = roleMark(doc, role) as Fake;
      assert.equal(mark.dataset.role, role);
      assert.equal(mark.role, "img");
      assert.equal(mark.ariaLabel, WORDS[role]);
      assert.equal(mark.title, WORDS[role]);
      assert.equal(mark.children.length, 0, "la marque ne dit pas le mot en texte : il est dans son nom accessible");
    }
  });

  test("chaque rôle a sa forme et sa couleur dans la feuille, et aucune forme n'est partagée", () => {
    const shapes = AGENT_ROLES.map((role) => new RegExp(`\\.role-mark\\[data-role="${role}"\\]\\s*\\{\\s*mask-image:\\s*(url\\([^;]+\\));`).exec(css)?.[1]);
    for (const shape of shapes) assert.ok(shape?.startsWith('url("data:image/svg+xml,'));
    assert.equal(new Set(shapes).size, 5);
    for (const role of AGENT_ROLES) assert.ok(css.includes(`[data-role="${role}"] { color: var(--role-${role}); }`), role);
  });

  test("seuls les écrans de la direction le posent : l'onglet Agents, ses lignes d'activité", () => {
    const users: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(VUE, dir), { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(js|css|html)$/.test(entry.name) && !path.startsWith(join("components", "role-mark")) && /role-mark|roleMark/.test(readFileSync(join(VUE, path), "utf8"))) users.push(path);
      }
    };
    walk("");
    assert.deepEqual(users, ["agents/agents.js", "index.html", "tokens.css"], "index.html ne fait que charger la feuille, tokens.css que nommer la marque dans un commentaire");
  });
});

describe("les couleurs des rôles", () => {
  test("celles de colors.ts sont celles des jetons --role-*, un jeton par rôle", () => {
    assert.deepEqual(COLORS.map(({ nom }) => nom), [...AGENT_ROLES]);
    for (const { nom, valeur } of COLORS) assert.equal(tokens.get(`--role-${nom}`), valeur, nom);
  });

  test(`aucune ne ressemble à une couleur d'état (vert, jaune, rouge, bleu, gris) ni au crème, ni à une autre : au moins ${DISTINCT} de CIEDE2000`, () => {
    const states = [...STATES, { nom: "cream", valeur: HUMAN }, { nom: "orange", valeur: tokens.get("--orange") ?? "" }, { nom: "light red", valeur: tokens.get("--rouge-clair") ?? "" }];
    assert.ok(PAGE.startsWith("#") && states.every(({ valeur }) => valeur.startsWith("#")));
    for (const [rank, { nom, valeur }] of COLORS.entries()) {
      for (const state of states) assert.ok(gap(valeur, state.valeur) >= DISTINCT, `${nom} (${valeur}) est trop près de ${state.nom} (${state.valeur}) : ${gap(valeur, state.valeur).toFixed(1)}`);
      for (const other of COLORS.slice(rank + 1)) assert.ok(gap(valeur, other.valeur) >= DISTINCT, `${nom} est trop près de ${other.nom} : ${gap(valeur, other.valeur).toFixed(1)}`);
    }
  });
});
