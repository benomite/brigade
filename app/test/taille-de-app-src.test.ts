// gates: compte app/src/
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { codeLines, codeLinesOf, isCounted } from "./helpers/code-lines.ts";

const SRC = resolve(import.meta.dirname, "../src");
const LIMIT = 50_295;

async function checkSize(dir: string, limit: number): Promise<void> {
  const files = readdirSync(dir, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && isCounted(entry.name)).map((entry) => join(entry.parentPath, entry.name));
  const counted = await codeLinesOf(files);
  const total = [...counted.values()].reduce((a, b) => a + b, 0);
  const biggest = [...counted].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file.slice(dir.length + 1).replaceAll("\\", "/")}`);
  assert.ok(total <= limit, `app/src is ${total} code lines, above ${limit}; the biggest files:\n${biggest.join("\n")}`);
}

test("app/src stays under 50,295 lines of code, comments, blank lines, prose and binary assets excluded (#4804, #5899; raised from 41,990 for GitLab, #5929, to 44,700 for the code-host file write, #6011, to 44,800 for the files a card asks for, #6012, to 45,000 for the answer field's files, #6013, to 45,200 for the merge of Codex with main, #6044, to 45,250 for the merge of main into the reviews epic, #6066, and to 45,400 for the share of reviews that reach the chef with images, #6276, and to 45,400 for the engine settings view moved from the runtime, #6358, and to 46,050 for the cards to look at, #6377, and to 46,300 for the long-term question card, #6386, and to 46,350 for the direction card's rules, #6411, and to 46,450 for the same columns, whole, on every view, #6434, and to 46,550 for the TODO card that asks nothing, #6433, and to 46,600 for one screen change, the same in the design review and on the cards to look at, #6447, and to 46,700 for the finishing touches of the tour of the app screens, #6435, and to 46,850 for the rail, kitchen and sheet code taken out of vue.js into their folders, #6524, and to 46,950 for the stations, agents, connection and settings code taken out of vue.js into their folders, #6526, and to 47,050 for the one folder per screen of the home and of the projects, #6525, and to 47,200 for the terminal views, project tabs, bar, opinion and background notice taken out of vue.js into their folders, #6530, and to 47,250 for the engines a project allows, #6563, and to 47,360 for the before/after diagram of a review, #6546, and to 47,470 for the review card that opens on that diagram, #6549, and to 47,630 for stopping a removed project on this computer's station, #6575 and the merge of main into the reviews epic, #6596, and to 47,640 for the full-text wrapper of the review card, #6605, and to 47,840 for the tokens by role on the card and the sheet, #6594, and to 48,150 for the tokens band of the project, #6595, and to 48,160 for the one list of token roles and the one read of the board's tokens, #6631, and to 48,180 for the board's tokens read through the one launcher of the tokens command, #6633, and to 48,205 for the tokens spent on no ticket in the project's band, #6636, and to 48,435 for launching a project's current build, #6628, and to 48,830 for the play-the-build card, #6629, and to 48,850 for the review diagram's recommended answer first and its files of each box behind the full text, #6651, and to 48,865 for Refuse beside Approve on the review card, #6653, and to 48,879 for the readable launch failure and the guarded play worktree, #6675, and to 49,404 for the phone's Second tab, the second the app and a station share and the bridge's terminal methods of a station, #6672, #6669, #6671, and to 49,720 for the stations of the account offered in « Who cooks », asked through their gists, and « Add a server », #6707, and to 50,070 for the model endpoint set up and tried from this computer's station card, #6734, and to 50,295 for the welcome that offers every engine of this computer, #6739)", async () => {
  await checkSize(SRC, LIMIT);
});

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
  "alpha",
  "beta",
];

export function add(a: number, b: number): number {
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
