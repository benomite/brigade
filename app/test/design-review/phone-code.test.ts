// The phone loads app/src/design-review in a WebView: no `Buffer`, no `process` there (#5184, #5503).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const DIR = resolve(import.meta.dirname, "../../src/design-review");

export function phoneFaults(source: string): string[] {
  const code = source.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join("\n");
  return [/\bBuffer\b/.test(code) && "Buffer: decode base64 with atob and a plain for loop into a Uint8Array", /\bprocess\./.test(code) && "process: the phone has none", /Uint8Array\.from\(/.test(code) && "Uint8Array.from(text, fn): a callback per byte takes 200 ms per MB; use a plain for loop"].filter((x): x is string => typeof x === "string");
}

test("the code of app/src/design-review uses nothing the phone's WebView lacks", () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".ts"))) assert.deepEqual(phoneFaults(readFileSync(join(DIR, file), "utf8")), [], `app/src/design-review/${file} is loaded by the phone (poserLesModules)`);
});

test("the check sees the old mistakes", () => {
  assert.equal(phoneFaults("const b = Buffer.from(x, 'base64');").length, 1);
  assert.equal(phoneFaults("const b = Uint8Array.from(atob(x), (c) => c.charCodeAt(0));").length, 1);
  assert.deepEqual(phoneFaults("// not Buffer\nconst b = atob(x);"), []);
});
