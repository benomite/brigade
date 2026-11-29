// Ce que l'app dessine des faits que la box rend : la commande lue, la forme qu'elle en comprend — et refuse, en disant quoi,
// quand ce n'est pas elle : jamais un tableau vide ni des zéros à la place — et la durée dite comme `status` la dit.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { COMMAND, understand, duration, type Facts } from "../src/facts.ts";

const FACTS: Facts = {
  etat: "ouverte",
  lu: "2026-10-12T10:04:11.000Z",
  compteurs: { rail: 2, auTravail: 1, aLaPass: 1, attend: 1, livres24h: 3 },
  attend: [{ ticket: 21, titre: "L'export du journal", url: "https://github.com/benomite/brigade/issues/21" }],
  attendAutres: [{ ticket: 22, titre: "Le format", url: null, qui: ["ana"] }],
};
const renderedOnes = (facts: object) => `${JSON.stringify(facts)}\n`;

function informs(text: string): string {
  const understood = understand(text);
  assert.ok("informe" in understood, `pris pour la forme : ${text}`);
  return understood.informe;
}

describe("les faits que l'app dessine", () => {
  test("la commande lue est `facts`", () => {
    assert.equal(COMMAND, "facts");
  });

  test("la forme est comprise telle qu'elle est écrite ; sans `attend` ni `attendAutres`, le champ manque, il n'est pas mis à vide", () => {
    assert.deepEqual(understand(renderedOnes(FACTS)), FACTS);
    const { attend: _a, attendAutres: _b, ...bare } = FACTS;
    const understood = understand(renderedOnes(bare));
    assert.deepEqual(understood, bare);
    assert.ok(!("attend" in understood) && !("attendAutres" in understood));
  });

  test("un rail calme, une adresse nulle, un mot d'état inconnu : ce sont des faits, pas une forme manquée", () => {
    const calm = { ...FACTS, etat: "muette", compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 }, attend: [{ ticket: 378, titre: "", url: null }] };
    assert.deepEqual(understand(renderedOnes(calm)), { ...calm, attendAutres: FACTS.attendAutres });
  });

  test("un champ que l'app ne connaît pas ne casse rien, et n'est pas gardé", () => {
    assert.deepEqual(understand(renderedOnes({ ...FACTS, quota: 62, rail: [{ ticket: 14 }], cooks: [] })), FACTS);
  });

  test("ce qui n'est pas la forme est refusé, en disant quoi : jamais des zéros à la place", () => {
    assert.match(informs("projet     brigade\nruntime    en marche depuis 3 h 12\n"), /this is not JSON/);
    assert.match(informs(""), /returned nothing/);
    assert.match(informs("null\n"), /is not an object/);
    assert.match(informs("[]\n"), /is not an object/);
    assert.match(informs(renderedOnes({ ...FACTS, etat: 3 })), /“etat”/);
    assert.match(informs(renderedOnes({ ...FACTS, lu: "tout à l'heure" })), /“lu”/);
    assert.match(informs(renderedOnes({ ...FACTS, compteurs: undefined })), /“compteurs”/);
    assert.match(informs(renderedOnes({ ...FACTS, attend: {} })), /attend/);
    assert.match(informs(renderedOnes({ ...FACTS, attend: [{ ticket: "21", titre: "", url: null }] })), /“attend\[0\]\.ticket”/);
    assert.match(informs(renderedOnes({ ...FACTS, attendAutres: {} })), /attendAutres/);
    assert.match(informs(renderedOnes({ ...FACTS, attendAutres: [{ ticket: 22, titre: "", url: null }] })), /attendAutres\[0\]\.qui/);
  });

  test("une entrée de `attend` à l'adresse manquante rend sa seule carte illisible ; la forme entière est comprise", () => {
    const understood = understand(renderedOnes({ ...FACTS, attend: [{ ticket: 378, titre: "" }] }));
    assert.ok(!("informe" in understood));
    assert.match(understood.attend?.[0]?.illisible ?? assert.fail("aucun élément illisible"), /attend\[0\]\.url/);
  });

  test("un compteur qui manque, ou qui n'est pas un nombre entier positif, refuse la forme entière : aucun n'est mis à zéro", () => {
    const cases = (["rail", "auTravail", "aLaPass", "attend", "livres24h"] as const).flatMap((name) => [undefined, null, "2", -1, 1.5, Number.NaN].map((value) => ({ name, value })));
    for (const { name, value } of cases) {
      assert.match(informs(renderedOnes({ ...FACTS, compteurs: { ...FACTS.compteurs, [name]: value } })), new RegExp(`“compteurs\\.${name}”`), `${name} = ${String(value)}`);
    }
  });

  test("une durée se dit comme `status` la dit", () => {
    assert.deepEqual([0, 999, 59_000, 60_000, 12 * 60_000, 3_599_000, 3_600_000, (3 * 60 + 2) * 60_000, 24 * 3_600_000 - 1, 2 * 24 * 3_600_000].map(duration), ["0 s", "0 s", "59 s", "1 min", "12 min", "59 min", "1 h 00", "3 h 02", "23 h 59", "2 d"]);
    // Deux horloges ne se croisent pas ici — mais une forme écrite à la main ne doit pas rendre un âge négatif.
    assert.equal(duration(-5_000), "0 s");
  });
});
