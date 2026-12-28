// gates: compte app/src/
// app/src stays under 48,350 lines of code (#4804, #5899; raised from 41,990 for GitLab, #5929, to 44,700 for the code-host file write, #6011, to 44,800 for the files a card asks for, #6012, to 45,000 for the answer field's files, #6013, to 45,200 for the merge of Codex with main, #6044, to 45,250 for the merge of main into the reviews epic, #6066, and to 45,400 for the share of reviews that reach the chef with images, #6276, and to 45,400 for the engine settings view moved from the runtime, #6358, and to 46,050 for the cards to look at, #6377, and to 46,300 for the long-term question card, #6386, and to 46,350 for the direction card's rules, #6411, and to 47,300 for the phone's Second screen, #6407, and to 47,800 for the computer's second sharing the channel's conversation, #6406, and to 47,800 for the merge repairing the epic, #6430, and to 48,000 for the same columns on every view, #6434, and the TODO card that asks nothing, #6433, and to 48,700 for the conversation channel moved from shared, #6450, and to 48,800 for one screen change, the same in the design review and on the cards to look at, #6447, and to 49,300 for the markdown reader moved from shared, #6462, lowered by the 1,258 lines the station's second moved to runtime/src/shared/, #6405, and raised for a file or a photo sent to the second from the phone, #6408, and for the merge of main into the epic, #6483, and to 48,350 for the finishing touches of the tour of the app screens, #6435): every file under it that is code is counted like the kitchen's code (#4777, #5821),
// after automatic formatting, without comments or blank lines (test/helpers/code-lines.ts): packing lines or adding comments changes
// nothing, so the ceiling is met by deleting code. Prose (.md, .txt) and binary assets (fonts, images) are not counted.
// The test formats the code with prettier, a dev dependency of the app.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { codeLines, codeLinesOf, isCounted } from "./helpers/code-lines.ts";

const SRC = resolve(import.meta.dirname, "../src");
const LIMIT = 48_350;

// Fails above the limit, printing the total and the biggest files.
async function checkSize(dir: string, limit: number): Promise<void> {
  const files = readdirSync(dir, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && isCounted(entry.name)).map((entry) => join(entry.parentPath, entry.name));
  const counted = await codeLinesOf(files);
  const total = [...counted.values()].reduce((a, b) => a + b, 0);
  const biggest = [...counted].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file.slice(dir.length + 1).replaceAll("\\", "/")}`);
  assert.ok(total <= limit, `app/src is ${total} code lines, above ${limit}; the biggest files:\n${biggest.join("\n")}`);
}

test("app/src stays under 48,350 lines of code, comments, blank lines, prose and binary assets excluded (#4804, #5899; raised from 41,990 for GitLab, #5929, to 44,700 for the code-host file write, #6011, to 44,800 for the files a card asks for, #6012, to 45,000 for the answer field's files, #6013, to 45,200 for the merge of Codex with main, #6044, to 45,250 for the merge of main into the reviews epic, #6066, and to 45,400 for the share of reviews that reach the chef with images, #6276, and to 45,400 for the engine settings view moved from the runtime, #6358, and to 46,050 for the cards to look at, #6377, and to 46,300 for the long-term question card, #6386, and to 46,350 for the direction card's rules, #6411, and to 47,300 for the phone's Second screen, #6407, and to 47,800 for the computer's second sharing the channel's conversation, #6406, and to 47,800 for the merge repairing the epic, #6430, and to 48,000 for the same columns on every view, #6434, and the TODO card that asks nothing, #6433, and to 48,700 for the conversation channel moved from shared, #6450, and to 48,800 for one screen change, the same in the design review and on the cards to look at, #6447, and to 49,300 for the markdown reader moved from shared, #6462, lowered by the 1,258 lines the station's second moved to runtime/src/shared/, #6405, and raised for a file or a photo sent to the second from the phone, #6408, and for the merge of main into the epic, #6483, and to 48,350 for the finishing touches of the tour of the app screens, #6435)", async () => {
  await checkSize(SRC, LIMIT);
});

// `n` statements, one code line each.
const lines = (n: number): string => "export const a = 1;\n".repeat(n);

test("the check fails, with the total and the biggest files, above the limit, and ignores prose and binary assets", async () => {
  const dir = mkdtempSync(join(tmpdir(), "taille-app-"));
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "sub", "a.ts"), lines(60));
  writeFileSync(join(dir, "font.woff2"), "x\n".repeat(500));
  writeFileSync(join(dir, "notes.md"), "words\n".repeat(500));
  await checkSize(dir, 100);
  writeFileSync(join(dir, "b.css"), "a {\n  color: red;\n}\n".repeat(14));
  await assert.rejects(checkSize(dir, 100), /is 102 code lines, above 100[\s\S]*60 sub\/a\.ts/);
});

test("adding comments or blank lines, or packing lines, never changes the count; only deleting code lowers it (#5899)", async () => {
  const spread = `// A comment.
export const LIST = [
  // One.
  "alpha",
  // Two.
  "beta",
];

export function add(a: number, b: number): number {
  // Adds.
  return a + b;
}
`;
  const packed = 'export const LIST = ["alpha", "beta"]; export function add(a: number, b: number): number { return a + b; }\n';
  const deleted = 'export const LIST = ["alpha", "beta"];\n';
  assert.equal(await codeLines(spread), await codeLines(packed));
  assert.ok((await codeLines(deleted)) < (await codeLines(packed)));
  assert.equal(await codeLines("a { /* c */ color: red; }\n/* d */\n", ".css"), await codeLines("a {\n  color: red;\n}\n", ".css"));
  assert.equal(await codeLines("# c\n\necho 1\n  # d\necho 2\n", ".sh"), 2);
  assert.equal(await codeLines("<!-- c -->\n<p>a</p>\n", ".html"), await codeLines("<p>a</p>\n", ".html"));
});

test("a comment added to a file of the folder never fails the ceiling (#5899)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "taille-app-"));
  writeFileSync(join(dir, "a.ts"), lines(60));
  await checkSize(dir, 60);
  writeFileSync(join(dir, "a.ts"), `// A long comment.\n/* Another,\n   on two lines. */\n\n${lines(60)}// And a last one.\n`);
  await checkSize(dir, 60);
  writeFileSync(join(dir, "a.ts"), lines(61));
  await assert.rejects(checkSize(dir, 60), /is 61 code lines, above 60/);
});
