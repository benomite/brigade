// La déclaration des outils d'un projet : ce que le lecteur garde, et une seule remarque par entrée refusée.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { agentHosts, readTools } from "../src/shared/tools-declaration.ts";

const file = (...tools: unknown[]) => JSON.stringify({ tools });
const ok = { name: "lint", command: "tools/lint.sh", hosts: ["api.example.com"] };

describe("readTools", () => {
  test("two valid tools, one with a secret and a capability, read into two tools", () => {
    const { tools, problemes } = readTools(file({ name: "godot-export", command: "tools/export.sh", hosts: ["*.godotengine.org", "Cdn.Example.com:8443"], secret: "GODOT_TOKEN", capability: "godot" }, ok));
    assert.deepEqual(problemes, []);
    assert.deepEqual(tools, [{ name: "godot-export", command: "tools/export.sh", hosts: ["*.godotengine.org", "cdn.example.com:8443"], secret: "GODOT_TOKEN", capability: "godot" }, ok]);
  });
  test("a tool that reaches no host leaves `hosts` out, or empty, and opens nothing", () => {
    const { tools, problemes } = readTools(file({ name: "shot", command: "tools/shot.sh", capability: "navigateur-headless" }, { name: "shot2", command: "tools/shot.sh", hosts: [] }));
    assert.deepEqual(problemes, []);
    assert.deepEqual(tools.map(({ hosts }) => hosts), [[], []]);
    assert.deepEqual(agentHosts(tools), []);
  });
  test("Brigade's own file declares the screen captures: no secret, the headless browser, and for capture the registry its setup installs from", () => {
    const { tools, problemes } = readTools(readFileSync(new URL("../../.brigade/tools.json", import.meta.url), "utf8"));
    assert.deepEqual(problemes, []);
    for (const name of ["capture", "drive"]) {
      const tool = tools.find((one) => one.name === name);
      assert.deepEqual(tool, { name, command: `scripts/capture-ecran/outil.sh ${name}`, hosts: name === "capture" ? ["registry.npmjs.org"] : [], capability: "navigateur-headless", display: true });
    }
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
  test("anything that looks like a secret value gives a problem, in the command as in the secret", () => {
    const values = ["ghp_abcdefghij0123456789", "github_pat_11ABCDEFG0abcdefgh", "sk-abcdefghijklmnopqrstuvwx", "xoxb-1234567890-abcdef", "AKIAIOSFODNN7EXAMPLE", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"];
    for (const value of values) {
      const inCommand = readTools(file({ ...ok, command: `tools/run.sh --key ${value}` }));
      assert.equal(inCommand.tools.length, 0, value);
      assert.match(inCommand.problemes[0]!, /`command` looks like a secret value/, value);
      const inSecret = readTools(file({ ...ok, secret: value }));
      assert.equal(inSecret.tools.length, 0, value);
      assert.equal(inSecret.problemes.length, 1, value);
    }
    assert.equal(readTools(file({ ...ok, command: "tools/sk-build.sh --mode=fast" })).problemes.length, 0);
  });
  test("a command outside the repository is refused", () => {
    assert.equal(readTools(file({ ...ok, command: "../x.sh" }, { ...ok, name: "b", command: "/bin/sh" })).problemes.length, 2);
  });
  test("a file that is not a tools list gives one problem", () => {
    assert.equal(readTools("nope").problemes.length, 1);
    assert.equal(readTools("{}").problemes.length, 1);
  });
});

describe("agentHosts", () => {
  test("the hosts of the tools without a secret, once each; a tool with a secret opens nothing to the agent", () => {
    const { tools } = readTools(file(ok, { ...ok, name: "b", hosts: ["api.example.com", "registry.npmjs.org"] }, { name: "c", command: "c.sh", hosts: ["upload.example.com"], secret: "TOKEN" }));
    assert.deepEqual(agentHosts(tools), ["api.example.com", "registry.npmjs.org"]);
  });
});
