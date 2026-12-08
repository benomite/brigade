// L'âge du rail et l'heure courte (vue/rail-age.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ageOfRail, hourOf, hourShort, staleSentence } from "../src/vue/rail-age.js";

describe("rail age", () => {
  it("says the age of what the box published, never negative", () => {
    assert.match(ageOfRail("2026-12-08T10:00:00Z", "2026-12-08T10:00:30Z"), /^rail as GitHub said it less than a minute ago/);
    assert.match(ageOfRail("2026-12-08T10:00:00Z", "2026-12-08T10:12:00Z"), /said it 12 min ago/);
    assert.match(ageOfRail("2026-12-08T10:00:00Z", "2026-12-08T11:05:00Z"), /said it 1 h 05 ago/);
    assert.match(ageOfRail("2026-12-08T10:00:00Z", "2026-12-08T09:00:00Z"), /less than a minute/);
  });
  it("writes the full hour in English", () => {
    assert.match(hourOf("2026-12-08T10:05:07Z"), /^\d{1,2}:05:07 (AM|PM)$/);
  });
  it("writes the short hour in English", () => {
    assert.match(hourShort("2026-12-08T10:05:00Z"), /^\d{1,2}:05 (AM|PM)$/);
  });
  it("says nothing of a recent read, and how long ago of an old one", () => {
    const now = Date.parse("2026-12-08T10:10:00Z");
    assert.equal(staleSentence("2026-12-08T10:08:30Z", now), undefined);
    assert.equal(staleSentence("2026-12-08T10:05:00Z", now), "up to date 5 min ago — the station has not answered since");
  });
});
