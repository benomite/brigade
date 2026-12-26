// Which prompts get the project view from the second's hook (#4195): the chef's messages only, not the background events
// (monitor, task notification); and the edge cases of the filter, one by one.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { blockage } from "../../../runtime/src/shared/second/blockage-of-second.ts";

const VUE = { banners: [{ label: "STOPPED", waitsFor: "a restart", waitsOn: "the chef" }], rail: [{ number: 221, title: "Espace card", displayed: "queued", real: "queued", waitsOn: "the chef" }] };

function withViews(view: object, trial: (views: string) => void) {
  const views = mkdtempSync(join(tmpdir(), "vue-4195-"));
  try {
    writeFileSync(join(views, "espace.json"), JSON.stringify(view));
    trial(views);
  } finally {
    rmSync(views, { recursive: true, force: true });
  }
}

test("un événement de fond (moniteur, notification de tâche) ne reçoit pas la vue, le message du chef oui", () => {
  withViews(VUE, (views) => {
    const events = [
      "<task-notification>\n<summary>Monitor event: the cook of #221 is blocked</summary>\n</task-notification>",
      "Monitor event: #221 stuck, what's happening",
    ];
    for (const prompt of events) assert.equal(blockage({ prompt }, { nom: "espace" }, views), "", prompt);
    assert.match(blockage({ prompt: "pourquoi on est bloqués ?" }, { nom: "espace" }, views), /STOPPED/);
  });
});

test("le crochet : un message sans question de blocage, ou un événement de fond qui en parle, ne reçoit rien", () => {
  withViews({ banners: [], rail: [] }, (views) => {
    assert.equal(blockage({ prompt: "bonjour" }, { nom: "espace" }, views), "");
    assert.equal(blockage({}, { nom: "espace" }, views), "");
    assert.equal(blockage({ prompt: "Monitor event: blocked" }, { nom: "espace" }, views), "");
    assert.notEqual(blockage({ prompt: "on est bloqués ?" }, { nom: "espace" }, views), "");
  });
});
