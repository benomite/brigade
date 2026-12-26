// A review that asks for a proof tool the project does not declare is told to the chef, and holds the tickets it covers until the tool is declared (#6107).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { KitchenSettings } from "../../src/shared/design/review-file.ts";
import type { Tool } from "../../src/shared/tools-declaration.ts";
import { proofMissing } from "../../src/shared/design/review-file.ts";
import { toolsGate } from "../../src/tools/ticket-tools.ts";

const CAPTURE: Tool = { name: "capture", command: "tools/capture.sh", hosts: [] };
const settings: KitchenSettings = { reviews: [{ paths: ["scenes/", "shaders/"], proof: "captures", judge: "chef" }, { paths: ["docs/"], proof: null, judge: "pass" }] };
const station = { name: "s", capabilities: new Set<string>(), secrets: new Set<string>() };

test("the message names the missing tool, the review that asks for it and what to add", () => {
  assert.match(proofMissing(settings.reviews[0], []).join(" "), /review of scenes\/, shaders\/ .*“capture”.*no such tool.*Add “capture” there/);
  assert.deepEqual(proofMissing(settings.reviews[0], [CAPTURE]), []);
  assert.deepEqual(proofMissing(settings.reviews[1], []), []);
});

test("a take of a ticket on the review's files waits and says why once; it resumes once the tool is declared", async () => {
  let declared: Tool[] = [], said = 0;
  const gate = toolsGate({ station: () => station, declared: async () => declared, settings: () => settings, comments: async () => [], comment: async () => { said++; } });
  const issues = [{ number: 1, title: "Add a lava scene in scenes/" }, { number: 2, title: "Fix the readme" }];
  const takes = [{ kind: "take", issue: 1 }, { kind: "take", issue: 2 }];
  assert.deepEqual(await gate.hold(takes, issues), [{ kind: "take", issue: 2 }]);
  assert.equal(said, 0);
  assert.deepEqual(await gate.hold(takes, issues), [{ kind: "take", issue: 2 }]);
  assert.equal(said, 1);
  declared = [CAPTURE];
  assert.deepEqual(await gate.hold(takes, issues), takes);
});
