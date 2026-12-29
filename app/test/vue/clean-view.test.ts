import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";
import { commentsOf, proseOfJsdoc } from "../helpers/comments-of.ts";

const VIEW = join(import.meta.dirname, "../../src/vue");
const APP = join(import.meta.dirname, "../..");
const REPOSITORY = join(APP, "..");

const ENTRY = new Set(["index.html", "vue.js", "vue.css", "tokens.css", "bridge.d.ts"]);
const filesUnder = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
const nameOf = (file: string) => relative(VIEW, file).split("\\").join("/");
const inView = (extension: RegExp) => filesUnder(VIEW).filter((file) => extension.test(file));

const forbiddenComments = (file: string): string[] => {
  const text = readFileSync(file, "utf8");
  if (/\.(js|ts)$/.test(file)) {
    return commentsOf(text)
      .filter(({ text: comment }) => comment !== "// @ts-check" && !(comment.startsWith("/**") && proseOfJsdoc(comment) === ""))
      .map(({ line }) => `${nameOf(file)}:${line}`);
  }
  if (file.endsWith(".css")) return [...text.matchAll(/\/\*[\s\S]*?\*\//g)].map((one) => `${nameOf(file)}:${text.slice(0, one.index).split("\n").length}`);
  return [...text.matchAll(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g)].map((one) => `${nameOf(file)}:${text.slice(0, one.index).split("\n").length}`);
};

describe("the root of the view holds only its entry", () => {
  test("no file sits there but the entry's, and the folders are the screens', components/ and fonts/", () => {
    const stray = readdirSync(VIEW, { withFileTypes: true }).filter((entry) => entry.isFile() && !ENTRY.has(entry.name)).map((entry) => entry.name);
    assert.deepEqual(stray, [], `app/src/vue/ holds only index.html, vue.js, vue.css, tokens.css, bridge.d.ts and folders. Move each of these into the folder of its screen (or components/):\n${stray.join("\n")}`);
  });

  test("vue.js builds no element itself: it imports, wires and mounts the screens", () => {
    const drawing = readFileSync(join(VIEW, "vue.js"), "utf8").split("\n").flatMap((line, at) => (/createElement\(|innerHTML|new Xterm|new FitAddon/.test(line) ? [`vue.js:${at + 1}`] : []));
    assert.deepEqual(drawing, [], `vue.js draws; move it into the folder of its screen:\n${drawing.join("\n")}`);
  });
});

describe("the view's files carry no comment and no dead code", () => {
  test("no comment, but the // @ts-check directive and the JSDoc tags tsc reads", () => {
    const found = inView(/\.(js|ts|css|html)$/).flatMap(forbiddenComments);
    assert.deepEqual(found, [], `Delete each comment (a name, a type or a split says what it said); a JSDoc keeps only its tags:\n${found.join("\n")}`);
  });

  test("the scan tells a comment from a string, a regex and a template", () => {
    const source = ['const a = "// not";', "const b = /\\/\\/ [/]/;", "const c = `${1 /* inside */} // not`;", "// real", "/** @param {string} a */"].join("\n");
    assert.deepEqual(commentsOf(source).map(({ text }) => text), ["/* inside */", "// real", "/** @param {string} a */"]);
  });

  test("a JSDoc holding prose is told, one holding only its tags is not", () => {
    assert.equal(proseOfJsdoc("/** @param {string} a @returns {number} */"), "");
    assert.equal(proseOfJsdoc("/**\n * @param {{ a: string,\n *   b: number }} options\n */"), "");
    assert.notEqual(proseOfJsdoc("/** What it does. @param {string} a */"), "");
    assert.notEqual(proseOfJsdoc("/** @param {string} a the name */"), "");
  });

  test("every export is imported by another file", () => {
    const others = [...filesUnder(join(APP, "src")), ...filesUnder(join(APP, "test")), ...filesUnder(join(REPOSITORY, "scripts")), ...filesUnder(join(REPOSITORY, "runtime/src"))].filter((file) => /\.(js|ts|cjs|mjs|html)$/.test(file) && !file.includes("node_modules"));
    const texts = new Map(others.map((file) => [file, readFileSync(file, "utf8")]));
    const unused: string[] = [];
    for (const file of inView(/\.(js|ts)$/).filter((one) => !one.endsWith(".d.ts"))) {
      const text = readFileSync(file, "utf8");
      const names = new Set<string>();
      for (const one of text.matchAll(/\bexport\s+(?:async\s+)?(?:const|function\*?|class|let|var|interface|type|enum)\s+([\w$]+)/g)) names.add(one[1]!);
      for (const list of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) for (const item of list[1]!.split(",")) names.add(item.trim().split(/\s+as\s+/).pop()!);
      names.delete("");
      for (const name of names) {
        const word = new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`);
        if (![...texts].some(([other, otherText]) => other !== file && word.test(otherText))) unused.push(`${nameOf(file)}: ${name}`);
      }
    }
    assert.deepEqual(unused, [], `Nothing imports these exports; drop the \`export\` (or the code if nothing calls it):\n${unused.join("\n")}`);
  });
});
