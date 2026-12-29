import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdTheKnowledgeOfProjects } from "../src/vue/know-how/hold-the-know-how-of-projects.js";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";

describe("the know-how of the projects", () => {
  it("holds one block per project, and gives the same one back", () => {
    const asked: string[] = [];
    const brigade = { savoirDuProjet: (name: string) => (asked.push(name), new Promise<never>(() => undefined)) };
    const of = holdTheKnowledgeOfProjects(documentOfFakes, { pont: brigade as never, reposer: () => undefined });
    const a = of({ nom: "a" });
    assert.equal(of({ nom: "a" }), a);
    assert.notEqual(of({ nom: "b" }), a);
  });
});
