import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { spotDeadCode, type Text } from "../../src/closing/dead-code.ts";
import { INTERFACE, serviceOf, SRC } from "./services.ts";

const slashed = (path: string) => path.split(sep).join("/");

export const ROOT = resolve(SRC, "../..");
const CODE = /\.(ts|js|mjs|cjs)$/;
const TEST = /(^|\/)(tests?|__tests__)\/|\.test\.[cm]?[jt]s$/;
const READERS = ["app/src", "scripts/capture-ecran"];

function codeUnder(root: string, dir: string): Text[] {
  if (!existsSync(join(root, dir))) return [];
  return readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && CODE.test(entry.name) && !entry.parentPath.includes("node_modules"))
    .map((entry) => slashed(relative(root, join(entry.parentPath, entry.name))))
    .filter((path) => !TEST.test(path))
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

const writes = (text: string, name: string) => new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(text);

export function unreachedExports(root: string, entries: readonly string[] = []): string[] {
  const code = codeUnder(root, "runtime/src").map(({ path, text }) => ({ path: path.slice("runtime/src/".length), text }));
  const readers = READERS.flatMap((dir) => codeUnder(root, dir));
  const problems = spotDeadCode([...code, ...readers])
    .filter(({ path }) => code.some((file) => file.path === path))
    .map(({ path, line, name }) => `${path}:${line} exports ${name}, which no code reaches: delete it, with what exists only for it`);
  for (const { path, text } of code.filter((file) => file.path.endsWith(`/${INTERFACE}`))) {
    const service = serviceOf(path) as string;
    const users = [...code.filter((file) => serviceOf(file.path) !== service || entries.includes(file.path)), ...readers].filter((file) => file.path !== path);
    for (const [, own, alias] of text.matchAll(/^ {2}(?:type )?([\w$]+)(?: as ([\w$]+))?,$/gm)) {
      const name = (alias ?? own) as string;
      if (!users.some((file) => writes(file.text, name))) problems.push(`${path} offers ${name}, which no other service and no entry point uses: take it out of the interface`);
    }
  }
  return problems;
}
