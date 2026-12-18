import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stationDocument, stationPublisher, STATION_FILE } from "../../src/account/github/publication.ts";

const held = { brigade: "station", nom: "box", machine: "Linux 6.1", version: "1.0", projets: ["brigade"], signeDeVie: "2026-01-01T00:00:00.000Z", cadenceMs: 60000, arreteeLe: null, appairage: null, echus: [], miseAJour: null, connexionMax: null };

function fake(engine: { id: string; fallback: boolean; until: number | null }, document: unknown = held) {
  const root = mkdtempSync(join(tmpdir(), "publication-"));
  writeFileSync(join(root, "appairage.json"), JSON.stringify({ gist: "abc123" }));
  const patched: Array<{ files: Record<string, { content: string }> }> = [];
  const gh = async (args: string[], input?: string) => {
    if (args.includes("PATCH")) { patched.push(JSON.parse(input ?? "{}")); return "{}"; }
    return JSON.stringify({ files: { [STATION_FILE]: { content: JSON.stringify(document) } } });
  };
  let clock = 1_000_000;
  const state = { engine };
  const publish = stationPublisher({ root, gh, engine: () => state.engine, now: () => clock });
  return { publish, patched, state, advance: (ms: number) => { clock += ms; } };
}

test("the station publishes the engine in service as `moteur` in its gist's brigade-station.json", async () => {
  const one = fake({ id: "codex", fallback: false, until: null });
  assert.equal(await one.publish(), true);
  const written = JSON.parse(one.patched[0]!.files[STATION_FILE]!.content);
  assert.deepEqual(written.moteur, { id: "codex", fallback: false, until: null });
  assert.equal(written.nom, "box");
  assert.deepEqual(written.projets, ["brigade"]);
});

test("while the main engine's quota is spent, `moteur` names the fallback and when the main engine comes back", async () => {
  const one = fake({ id: "claude", fallback: true, until: 1_700_000_000_000 });
  await one.publish();
  assert.deepEqual(JSON.parse(one.patched[0]!.files[STATION_FILE]!.content).moteur, { id: "claude", fallback: true, until: 1_700_000_000_000 });
});

test("it writes again when the engine changes, not before a beat otherwise", async () => {
  const one = fake({ id: "codex", fallback: false, until: null });
  await one.publish();
  assert.equal(await one.publish(), false);
  one.state.engine = { id: "claude", fallback: true, until: 5 };
  assert.equal(await one.publish(), true);
  one.advance(300_000);
  assert.equal(await one.publish(), true);
  assert.equal(one.patched.length, 3);
});

test("it writes nothing into a gist that is not a station's, and a document keeps no stale `moteur`", async () => {
  const other = fake({ id: "codex", fallback: false, until: null }, { brigade: "other" });
  assert.equal(await other.publish(), false);
  assert.equal(other.patched.length, 0);
  assert.equal("moteur" in stationDocument({ ...held, moteur: { id: "old" } }, undefined, 0), false);
});
