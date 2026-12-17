// The engines the settings offer are the engines that run (`ENGINES`), by id and name: an engine added to one and not the other fails here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINES } from "../src/engine/index.ts";
import { ENGINES_SHOWN } from "../src/shared/engines-shown.ts";

test("the engines the settings offer are the runtime's ENGINES, no more and no fewer", () => {
  assert.deepEqual(ENGINES_SHOWN, ENGINES.map((one) => ({ id: one.id, name: one.name })));
});
