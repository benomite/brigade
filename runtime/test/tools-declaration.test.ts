// La déclaration des outils d'un projet : ce que le lecteur garde, et une seule remarque par entrée refusée.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTools } from "../src/shared/tools-declaration.ts";

const file = (...tools: unknown[]) => JSON.stringify({ tools });
const ok = { name: "lint", command: "tools/lint.sh", hosts: ["api.example.com"] };

describe("readTools", () => {
  test("two valid tools, one with a secret and a capability, read into two tools", () => {
    const { tools, problemes } = readTools(file({ name: "godot-export", command: "tools/export.sh", hosts: ["*.godotengine.org", "Cdn.Example.com:8443"], secret: "GODOT_TOKEN", capability: "godot" }, ok));
    assert.deepEqual(problemes, []);
    assert.deepEqual(tools, [{ name: "godot-export", command: "tools/export.sh", hosts: ["*.godotengine.org", "cdn.example.com:8443"], secret: "GODOT_TOKEN", capability: "godot" }, ok]);
  });
  test("each bad entry gives one problem and leaves the others", () => {
    const { tools, problemes } = readTools(file(
      { ...ok, name: "a", hosts: ["10.0.0.1"] }, ok, { ...ok }, { name: "b", hosts: ["x.example.com"] }, { ...ok, name: "c", extra: 1 }, { ...ok, name: "d" },
    ));
    assert.deepEqual(tools.map(({ name }) => name), ["lint", "d"]);
    assert.equal(problemes.length, 4);
    assert.match(problemes[0]!, /tool 1 .*not a host/);
    assert.match(problemes[1]!, /tool 3 .*already used/);
    assert.match(problemes[2]!, /tool 4 .*`command` is missing/);
    assert.match(problemes[3]!, /tool 5 .*field not allowed: `extra`/);
  });
  test("a secret value is refused, only a name passes; a field that carries a value is refused", () => {
    const { tools, problemes } = readTools(file({ ...ok, name: "a", secret: "ghp_abcdef0123456789" }, { ...ok, name: "b", token: "abc" }, { ...ok, name: "c", secret: "API_KEY" }));
    assert.deepEqual(tools.map(({ name }) => name), ["c"]);
    assert.equal(problemes.length, 2);
  });
  test("a command outside the repository is refused", () => {
    assert.equal(readTools(file({ ...ok, command: "../x.sh" }, { ...ok, name: "b", command: "/bin/sh" })).problemes.length, 2);
  });
  test("a file that is not a tools list gives one problem", () => {
    assert.equal(readTools("nope").problemes.length, 1);
    assert.equal(readTools("{}").problemes.length, 1);
  });
});
