// Le second ne s'ouvre jamais sur les écrans d'accueil de `claude` (#5642).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileOfClaude, passFirstRun } from "../src/second/first-run.ts";

const home = () => mkdtempSync(join(tmpdir(), "first-run-"));

describe("les écrans d'accueil de claude", () => {
  test("sur un poste où claude n'a jamais tourné, l'onboarding et le thème sont réglés", () => {
    const dir = home();
    try {
      passFirstRun({}, dir);
      assert.deepEqual(JSON.parse(readFileSync(join(dir, ".claude.json"), "utf8")), { hasCompletedOnboarding: true, theme: "dark" });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("CLAUDE_CONFIG_DIR décide du fichier", () => {
    const dir = home();
    try {
      passFirstRun({ CLAUDE_CONFIG_DIR: join(dir, "cfg") }, dir);
      assert.equal(JSON.parse(readFileSync(fileOfClaude({ CLAUDE_CONFIG_DIR: join(dir, "cfg") }, dir), "utf8")).hasCompletedOnboarding, true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("les réglages existants du chef ne sont pas réécrits, seul ce qui manque est ajouté", () => {
    const dir = home();
    try {
      writeFileSync(join(dir, ".claude.json"), JSON.stringify({ theme: "light", projects: { a: 1 } }));
      passFirstRun({}, dir);
      assert.deepEqual(JSON.parse(readFileSync(join(dir, ".claude.json"), "utf8")), { theme: "light", projects: { a: 1 }, hasCompletedOnboarding: true });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("un fichier illisible n'est pas touché", () => {
    const dir = home();
    try {
      writeFileSync(join(dir, ".claude.json"), "{ not json");
      passFirstRun({}, dir);
      assert.equal(readFileSync(join(dir, ".claude.json"), "utf8"), "{ not json");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
