// A station whose update failed, and whose return to the version before failed too, says so where the chef reads: one
// kitchen defect on Brigade's repository per failure (#6149).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ecrireEtatMiseAJour, type Issue } from "../../src/mise-a-jour/etat.ts";
import { failedReturnTeller } from "../../src/mise-a-jour/failed-return.ts";
import { repertoireTemporaire } from "../outils.ts";

test("a return that failed too is told once on Brigade's repository, as a kitchen defect; a return that worked says nothing (#6149)", async (t) => {
  const root = repertoireTemporaire(t), dir = repertoireTemporaire(t);
  mkdirSync(join(root, "kitchen"));
  const calls: string[][] = [], said: string[] = [];
  const gh = async (args: string[], input?: string) => {
    calls.push([...args, input ?? ""]);
    return args[0] === "issue" && args[1] === "list" ? "[]" : args[0] === "issue" && args[1] === "create" ? "https://github.com/benomite/brigade/issues/42\n" : "";
  };
  const tell = failedReturnTeller({ dir, root, gh, station: "box", say: (line) => void said.push(line) });
  const state = (derniere: Issue) => ecrireEtatMiseAJour(dir, { installee: "1.0.0", disponible: "1.1.0", gelee: false, verifieeLe: derniere.le, verification: null, retenue: null, ratees: ["1.1.0"], derniere });
  const back = { quoi: "revenue", visee: "1.1.0", restauree: "1.0.0", motif: "le projet espace n'est plus servi en 1.1.0 : le clone manque en 120 s (systemd : active)", le: "2026-12-21T18:44:00.000Z", servis: ["brigade", "espace"] } as const;
  const created = () => calls.filter((call) => call[0] === "issue" && call[1] === "create");

  state({ ...back, retour: null });
  await tell();
  assert.deepEqual(calls, [], "a return that worked says nothing");

  state({ ...back, retour: "le projet espace n'est plus servi en 1.0.0 : le clone manque en 120 s (systemd : active)" });
  await tell();
  await tell();
  assert.equal(created().length, 1, "told once, not at every turn");
  const [call] = created();
  assert.ok(call?.includes("Station box: its update failed, and so did its return to 1.0.0"), JSON.stringify(call));
  assert.ok(call?.includes("fire,prio:0,kitchen-defect"), JSON.stringify(call));
  assert.match(call?.at(-1) ?? "", /le retour en version 1\.0\.0 a échoué aussi : le projet espace n'est plus servi en 1\.0\.0 : le clone manque/);
  assert.match(call?.at(-1) ?? "", /tries no new version/);
  assert.deepEqual(said, ["station: kitchen defect filed as benomite/brigade#42"]);

  state({ ...back, le: "2026-12-21T19:44:00.000Z", retour: "la station ne s'est pas dite en service en 1.0.0 en 120 s (systemd : active)" });
  await tell();
  assert.equal(created().length, 2, "another failure is told again");
});
