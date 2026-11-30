// The fault of #4960 is read from the run's files, never from the wording of the answers (#5006).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { finalAnswer } from "../src/final-answer.ts";
import { notificationFault } from "../src/notification-fault.ts";

const ev = (event: object) => JSON.stringify({ session_id: "s", ...event });
const say = (text: string) => ev({ type: "assistant", message: { content: [{ type: "text", text }] } });
const result = (text: string) => ev({ type: "result", result: text });
const notified = ev({ type: "user", origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification>stopped</task-notification>" } });
const REAL = "Criterion 1: served.\nCriterion 2: tests green.";

const keep = (...runs: Array<[string, string]>) => {
  const done = mkdtempSync(join(tmpdir(), "done-"));
  for (const [name, stream] of runs) {
    mkdirSync(join(done, name));
    writeFileSync(join(done, name, "stream.jsonl"), stream);
  }
  return done;
};

test("the stream tells the answer to a notification that followed the real final answer", () => {
  assert.equal(finalAnswer([say("a"), result(REAL), notified, say("Nothing."), result("Nothing.")].join("\n")).late, "Nothing.");
  assert.equal(finalAnswer([say("a"), result(REAL)].join("\n")).late, "");
  // A later answer that counts (the agent worked) is the final answer: nothing is late.
  assert.equal(finalAnswer([result(REAL), notified, ev({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: {} }] } }), result("New report.")].join("\n")).late, "");
});

test("the fault is a description holding the late answer and not the real one, in the ticket's last cook run", () => {
  const stream = [say("a"), result(REAL), notified, say("Nothing."), result("Nothing.")].join("\n");
  const done = keep(["900-cook-7", "bad stream"], ["1000-cook-7", stream], ["1100-cook-8", "bad stream"]);
  assert.equal(notificationFault(done, 7, "Closes #7\n\nNothing.\n"), true);
  assert.equal(notificationFault(done, 7, `Closes #7\n\n${REAL}\n`), false);
  assert.equal(notificationFault(done, 7, "Another report."), false);
  assert.equal(notificationFault(done, 7, `${REAL}\n\nNothing.`), false, "the real report is there too");
  assert.equal(notificationFault(done, 9, "Nothing."), false, "no run kept for the ticket");
  assert.equal(notificationFault(join(done, "missing"), 7, "Nothing."), false, "no folder");
  // The newest run counts, not an older one.
  assert.equal(notificationFault(keep(["900-cook-7", stream], ["1000-cook-7", [say("a"), result(REAL)].join("\n")]), 7, "Nothing."), false);
  assert.equal(notificationFault(keep(["9-cook-7", [say("a"), result(REAL)].join("\n")], ["10-cook-7", stream]), 7, "Nothing."), true, "newest by number, not by name");
});
