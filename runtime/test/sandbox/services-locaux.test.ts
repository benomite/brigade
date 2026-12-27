// Les services locaux qu'un projet déclare : le bac à sable du cook ouvre
// exactement leur hôte et leur port, et rien d'autre.
import assert from "node:assert/strict";
import { test } from "node:test";
import { configurer, type Cook } from "../../src/bac-a-sable/configuration.ts";
import { dansLeBacASableLocal } from "../../src/bac-a-sable/local.ts";
import { reglesDuProjet } from "../../src/bac-a-sable/reseau.ts";
import type { ServiceLocal } from "../../src/bac-a-sable/services-locaux.ts";

const projet = (services?: ServiceLocal[]): Cook => ({
  worktree: "/Users/chef/brigade-wt/3055-x",
  caches: [],
  hotes: reglesDuProjet([]),
  home: "/Users/chef",
  ...(services === undefined ? {} : { services }),
});
const domaines = (cook: Cook) => configurer(cook).reglages.sandbox.network.allowedDomains;

test("un projet qui déclare Postgres sur localhost:5432 : le bac à sable le joint, et pas un autre port", () => {
  const ouverts = domaines(projet([{ hote: "localhost", port: 5432 }]));
  assert.ok(ouverts.includes("localhost:5432"));
  assert.equal(ouverts.includes("localhost:5433"), false);
  assert.equal(ouverts.includes("localhost"), false);
  assert.equal(ouverts.includes("127.0.0.1:5432"), false);
});

test("un projet sans service local a les règles d'aujourd'hui, octet pour octet", () => {
  const aujourdhui = JSON.stringify(configurer(projet()).reglages);
  assert.equal(JSON.stringify(configurer(projet([])).reglages), aujourdhui);
  assert.equal(JSON.stringify(configurer(projet([])).reglages), aujourdhui);
  assert.equal(JSON.stringify(configurer({ ...projet(), services: [] }).reglages), aujourdhui);
});

test("au lancement d'un cook, le bac à sable local relit les services du dépôt", () => {
  let services: ServiceLocal[] = [{ hote: "localhost", port: 5432 }];
  const bac = { version: "x", home: "/Users/chef", caches: [], hotes: () => reglesDuProjet([]), services: () => services };
  const args = ["-p", "--permission-mode", "bypassPermissions", "--setting-sources", "project"];
  const reglages = (a: string[]) => a[a.indexOf("--settings") + 1]!;
  assert.match(reglages(dansLeBacASableLocal(bac, args, "/Users/chef/brigade-wt/1-x")), /"localhost:5432"/);
  services = [];
  assert.doesNotMatch(reglages(dansLeBacASableLocal(bac, args, "/Users/chef/brigade-wt/1-x")), /localhost/);
});
