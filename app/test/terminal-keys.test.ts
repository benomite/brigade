// Les touches du terminal : ce qui est écrit, et le geste de copier-coller (vue/terminal-keys.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { displace, linesOfWheel, pressedPapers } from "../src/vue/terminal-keys.js";

describe("terminal keys", () => {
  it("writes the line-editing sequence for a modified arrow or Backspace, and leaves the rest to xterm", () => {
    assert.equal(displace({ key: "ArrowLeft", shiftKey: false, altKey: true }), "\x1bb");
    assert.equal(displace({ key: "ArrowRight", shiftKey: false, metaKey: true }), "\x05");
    assert.equal(displace({ key: "ArrowUp", shiftKey: true }), "\x1b[A");
    assert.equal(displace({ key: "Backspace", shiftKey: false, altKey: true }), "\x1b\x7f");
    assert.equal(displace({ key: "ArrowLeft", shiftKey: false }), undefined);
    assert.equal(displace({ key: "a", shiftKey: false, ctrlKey: true }), undefined);
  });

  it("converts a wheel step to lines whatever its unit", () => {
    assert.equal(linesOfWheel({ deltaY: 30, deltaMode: 0 }, { cellHeight: 15, rows: 24 }), 2);
    assert.equal(linesOfWheel({ deltaY: 3, deltaMode: 1 }, { cellHeight: 15, rows: 24 }), 3);
    assert.equal(linesOfWheel({ deltaY: 1, deltaMode: 2 }, { cellHeight: 15, rows: 24 }), 24);
  });

  it("copies and pastes with Ctrl outside a Mac only, and Ctrl+C copies only with a selection", () => {
    const ctrlC = { key: "c", shiftKey: false, ctrlKey: true };
    assert.equal(pressedPapers(ctrlC, { mac: false, selection: true }), "copier");
    assert.equal(pressedPapers(ctrlC, { mac: false, selection: false }), undefined);
    assert.equal(pressedPapers({ ...ctrlC, shiftKey: true }, { mac: false, selection: false }), "copier");
    assert.equal(pressedPapers({ key: "v", shiftKey: false, ctrlKey: true }, { mac: false, selection: false }), "coller");
    assert.equal(pressedPapers(ctrlC, { mac: true, selection: true }), undefined);
  });
});
