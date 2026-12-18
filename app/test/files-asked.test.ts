// The files a park asks the chef for (#6012): read from the kitchen's `<!-- brigade:files -->` marker.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parkedChefCard } from "../src/board/parked-chef-github.ts";

const comment = (body: string) => ({ id: 1, body, author_association: "OWNER", created_at: "2026-12-18T00:00:00Z" });

describe("la carte d'un parc qui demande des fichiers", () => {
  test("le marqueur donne la branche et les fichiers attendus ; le texte ne le montre pas", () => {
    const card = parkedChefCard([comment("Parked for the chef by its cook: Which voice?\n\n<!-- brigade:files branch=cook/1-github -->\n- `assets/_inbox/voice-intro.ogg` — the intro voice\n- `assets/_inbox/voice-outro.ogg` — the outro voice")]);
    assert.equal(card.branche, "cook/1-github");
    assert.deepEqual(card.fichiers, [{ chemin: "assets/_inbox/voice-intro.ogg", quoi: "the intro voice" }, { chemin: "assets/_inbox/voice-outro.ogg", quoi: "the outro voice" }]);
    assert.ok(!card.texte.includes("brigade:files"));
  });

  test("un marqueur sans ligne : la branche, aucun fichier ; sans marqueur : ni l'un ni l'autre", () => {
    assert.deepEqual(parkedChefCard([comment("Parked for the chef by its cook: Q?\n\n<!-- brigade:files branch=cook/1-github -->")]).fichiers, []);
    const plain = parkedChefCard([comment("Parked for the chef by its cook: Q?")]);
    assert.equal(plain.branche, undefined);
    assert.equal(plain.fichiers, undefined);
  });
});
