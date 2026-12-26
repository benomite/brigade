// The gate's rules follow the project's declared services: the kitchen publishes
// them in `network.json`, the gate reads them back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { allowlistPublisher, publishedList } from "../src/station/porte-journal.ts";
import { autorise } from "../src/bac-a-sable/reseau.ts";
import type { Providers } from "../src/shared/providers.ts";
import { repertoireTemporaire } from "./outils.ts";

const noDeclaration = async (args: string[]) => (args[0] === "ls-tree" ? "" : "");

async function gateAllows(t: Parameters<typeof repertoireTemporaire>[0], providers: { ticketStore: string; codeHost: string } | undefined, host: string): Promise<boolean> {
  const file = join(repertoireTemporaire(t), "network.json");
  await allowlistPublisher(file, "main", noDeclaration, () => {}, () => providers as Providers | undefined)();
  return autorise(publishedList({ published: file })(true), host, 443);
}

test("a GitLab project's gate allows gitlab.com, a GitHub project's gate refuses it", async (t) => {
  for (const providers of [{ ticketStore: "gitlab", codeHost: "gitlab" }, { ticketStore: "github", codeHost: "gitlab" }, { ticketStore: "gitlab", codeHost: "github" }]) {
    assert.equal(await gateAllows(t, providers, "gitlab.com"), true, JSON.stringify(providers));
  }
  assert.equal(await gateAllows(t, { ticketStore: "github", codeHost: "github" }, "gitlab.com"), false);
  assert.equal(await gateAllows(t, undefined, "gitlab.com"), false);
  assert.equal(await gateAllows(t, { ticketStore: "gitlab", codeHost: "gitlab" }, "github.com"), true);
});

test("a list published before services existed is a GitHub project's", (t) => {
  const file = join(repertoireTemporaire(t), "network.json");
  writeFileSync(file, JSON.stringify({ base: "main", hosts: [], problems: [] }));
  const rules = publishedList({ published: file })(true);
  assert.equal(autorise(rules, "gitlab.com", 443), false);
  assert.equal(autorise(rules, "github.com", 443), true);
});
