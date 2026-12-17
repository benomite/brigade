// The size of a file for the app/src ceiling (#5899), counted as the runtime's ceilings are (runtime/test/kitchen/code-lines.ts, #5821):
// its lines of code after automatic formatting (prettier, 80 columns), without comments or blank lines. Packing lines or
// shortening comments changes nothing; only deleting code lowers the count. Scripts and JSON-like data (.ts, .js, .cjs, .css, .html,
// .sh, .tsv) are code; prose (.md, .txt) and binary assets are not counted.
// The files are shared among worker threads, and the count of a text already seen (same text, same prettier) is kept in the temporary folder.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { extname, join } from "node:path";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { format, version, type Options } from "prettier";
import * as babel from "prettier/plugins/babel";
import * as estree from "prettier/plugins/estree";
import * as html from "prettier/plugins/html";
import * as postcss from "prettier/plugins/postcss";
import * as typescript from "prettier/plugins/typescript";

const CACHE = join(tmpdir(), `brigade-app-code-lines-${version}`);
const SCRIPTS = new Set([".ts", ".js", ".cjs", ".mjs"]);
const LINES_ONLY = new Set([".sh", ".tsv"]);

export function isCounted(file: string): boolean {
  const extension = extname(file).toLowerCase();
  return SCRIPTS.has(extension) || LINES_ONLY.has(extension) || extension === ".css" || extension === ".html";
}

const nonBlank = (text: string): number => text.split("\n").filter((line) => line.trim() !== "").length;

// `source` with the comments cut out, then formatted.
async function formatted(source: string, extension: string): Promise<string> {
  if (extension === ".css") {
    const options: Options = { parser: "css", plugins: [postcss], printWidth: 80 };
    return format(source.replace(/\/\*[\s\S]*?\*\//g, ""), options);
  }
  if (extension === ".html") {
    const options: Options = { parser: "html", plugins: [html, postcss, babel, estree], printWidth: 80 };
    return format(source.replace(/<!--[\s\S]*?-->/g, ""), options);
  }
  // TypeScript's own parser: babel-ts refuses an arrow with a return type inside a conditional, which main.ts has.
  const parser = extension === ".ts" ? "typescript" : "babel";
  const options: Options = { parser, plugins: [typescript, babel, estree], printWidth: 80 };
  const ast = (await (extension === ".ts" ? typescript.parsers.typescript : babel.parsers.babel).parse(source, options as never)) as { comments: { start?: number; end?: number; range?: [number, number] }[] };
  let bare = source;
  const spans = ast.comments.map((c): [number, number] => c.range ?? [c.start as number, c.end as number]);
  for (const [start, end] of spans.sort((a, b) => b[0] - a[0])) bare = bare.slice(0, start) + bare.slice(end);
  return format(bare, options);
}

export async function codeLines(source: string, extension = ".ts"): Promise<number> {
  if (extension === ".sh") return nonBlank(source.replace(/^\s*#.*$/gm, ""));
  if (extension === ".tsv") return nonBlank(source);
  const kept = join(CACHE, createHash("sha256").update(extension).update(source).digest("hex"));
  try {
    return Number(readFileSync(kept, "utf8"));
  } catch {}
  const count = nonBlank(await formatted(source, extension));
  try {
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(kept, String(count));
  } catch {}
  return count;
}

// The code lines of each file, read in parallel.
export async function codeLinesOf(files: string[]): Promise<Map<string, number>> {
  const workers = Math.max(1, Math.min(availableParallelism(), 6, files.length));
  const parts = await Promise.all(
    Array.from({ length: workers }, (_, i) => files.filter((_, j) => j % workers === i)).map(
      (part) =>
        new Promise<[string, number][]>((done, fail) => {
          const worker = new Worker(import.meta.filename);
          worker.once("message", done);
          worker.once("error", fail);
          worker.postMessage(part);
        }),
    ),
  );
  return new Map(parts.flat());
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.once("message", async (files: string[]) => {
    port.postMessage(await Promise.all(files.map(async (file) => [file, await codeLines(readFileSync(file, "utf8"), extname(file).toLowerCase())] as [string, number])));
    process.exit(0);
  });
}
