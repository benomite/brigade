// The services of runtime/src (#6443): one folder each, one interface each (`<service>/index.ts`), and the entry points that call
// them. What the services' tests and the size test share: the folders, the imports of a file, the table of entry points.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { commentsIn } from "../kitchen/code-lines.ts";
import { spotDeadCode, type Text } from "../../src/closing/dead-code.ts";
import { dirname, join, relative, resolve, sep } from "node:path";

export const SRC = resolve(import.meta.dirname, "../../src");
export const README = resolve(import.meta.dirname, "../../../docs/runtime/README.md");
export const INTERFACE = "index.ts";

const slashed = (path: string) => path.split(sep).join("/");

// Every .ts file under a folder, named from `src`.
export function filesUnder(src: string, dir = src): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(src, join(dir, entry.name)) : entry.name.endsWith(".ts") ? [slashed(relative(src, join(dir, entry.name)))] : []));
}

// The services: the folders of runtime/src.
export const servicesOf = (src: string): string[] => readdirSync(src, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

// The service a file belongs to ("kitchen/kitchen.ts" → "kitchen"), or null for a file loose at the root.
export const serviceOf = (file: string): string | null => (file.includes("/") ? (file.split("/")[0] as string) : null);

// What a file imports from runtime/src, named from `src`: its `import … from`, `export … from` and `import(…)` of a relative path.
export function importsOf(src: string, file: string, source = readFileSync(join(src, file), "utf8")): string[] {
  // Without its line comments, where an import may be quoted (a `//` after a `:` is a URL, kept).
  const text = source.replace(/(^|[\s,{(])\/\/[^\n]*/g, "$1");
  const specs = [...text.matchAll(/(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[\w*\s,{}$]*?\s+from\s+)?["'](\.[^"']+)["']|\bimport\(\s*["'](\.[^"']+)["']\s*\)/g)].map((m) => (m[1] ?? m[2]) as string);
  return specs.map((spec) => resolve(dirname(join(src, file)), spec)).filter((target) => target.startsWith(src + sep)).map((target) => slashed(relative(src, target)));
}

// The files a program loads when it runs: what it imports, then what they import, but no `import type` or `export type`,
// which nothing loads.
export function loadedBy(src: string, entry: string): string[] {
  const seen = new Set<string>(), todo = [entry];
  while (todo.length) {
    const file = todo.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(join(src, file), "utf8").replace(/(^|[;\n])\s*(?:import|export)\s+type\s[^;]*?from\s*["'][^"']+["']/g, "$1");
    todo.push(...importsOf(src, file, text));
  }
  return [...seen].sort();
}

// The first cell of each row of the "Entry point" table: every backticked .ts path, under runtime/src.
export function entryPointsOf(readme: string): string[] {
  const rows = readme.split("\n").filter((line) => line.startsWith("|"));
  const header = rows.findIndex((row) => /^\|\s*Entry point\s*\|/.test(row));
  const body = header < 0 ? [] : rows.slice(header + 2);
  return body.flatMap((row) => [...(row.split("|")[1] ?? "").matchAll(/`([^`]+\.ts)`/g)].map((m) => m[1] as string));
}

// The station's programs: `kitchen/main.ts` and the table's entry points.
export const entryPoints = (readme = README): string[] => [...new Set(["kitchen/main.ts", ...entryPointsOf(readFileSync(readme, "utf8"))])];

// Every import of a service's internal file by another service, and every import of an entry point that is not an interface.
export function boundaryBreaches(src: string, entries: readonly string[] = []): string[] {
  const breaches: string[] = [];
  for (const file of filesUnder(src)) {
    const own = serviceOf(file);
    for (const target of importsOf(src, file)) {
      const service = serviceOf(target);
      if (service === null || target === `${service}/${INTERFACE}`) continue;
      if (service !== own) breaches.push(`${file} imports ${target}, internal to the service ${service}: import it from ${service}/${INTERFACE}`);
      else if (entries.includes(file)) breaches.push(`${file} is an entry point and imports ${target}: an entry point calls services by their interface only, so import it from ${service}/${INTERFACE}`);
    }
  }
  return breaches;
}

// What is wrong with the services' layout and interfaces: a file loose at the root, a service with no interface, an interface
// that holds code or a re-export from another service: it says what the service offers by its names and types alone.
export function interfaceProblems(src: string): string[] {
  const problems = readdirSync(src, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => `${entry.name} is loose at the root of runtime/src: move it into the folder of its service`);
  for (const service of servicesOf(src)) {
    const file = `${service}/${INTERFACE}`;
    if (!existsSync(join(src, file))) {
      problems.push(`the service ${service} has no interface: write ${file}, the exports of its files that other services use`);
      continue;
    }
    let open = false;
    for (const line of readFileSync(join(src, file), "utf8").split("\n")) {
      if (line.trim() === "") continue;
      if (!open && /^export (?:type )?\{$/.test(line)) open = true;
      else if (open && /^\} from "\.\/[^"]+\.ts";$/.test(line) && !line.includes("..")) open = false;
      else if (!(open && /^ {2}(?:type )?[\w$]+(?: as [\w$]+)?,$/.test(line))) problems.push(`${file} holds more than its exports: ${line.trim()} — an interface only re-exports its service's files (\`export {\` … \`} from "./file.ts";\`)`);
    }
  }
  return problems;
}

export async function commentProblems(src: string): Promise<string[]> {
  const problems: string[] = [];
  for (const file of filesUnder(src)) {
    for (const comment of await commentsIn(readFileSync(join(src, file), "utf8"))) {
      problems.push(`${file}:${comment.loc.start.line} holds a comment: the code is its own documentation, so rename, type or split what the comment explains, put its why in the test that guards it, and delete commented-out code (git keeps it)`);
    }
  }
  return problems;
}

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
