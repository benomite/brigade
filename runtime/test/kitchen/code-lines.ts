// The size of a file for the code ceilings (#5821): its lines of code after automatic formatting (prettier, 80 columns),
// without comments or blank lines. Packing lines or shortening comments changes nothing; only deleting code lowers the count.
// Formatting takes about 2 s for the whole runtime, so the files are shared among worker threads and the count of a text
// already seen (same text, same prettier) is kept in the temporary folder.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { format, version, type Options } from "prettier";
import * as babel from "prettier/plugins/babel";
import * as estree from "prettier/plugins/estree";

const OPTIONS: Options = { parser: "babel-ts", plugins: [babel, estree], printWidth: 80 };

const CACHE = join(tmpdir(), `brigade-code-lines-${version}`);

export async function codeLines(source: string): Promise<number> {
  const kept = join(CACHE, createHash("sha256").update(source).digest("hex"));
  try {
    return Number(readFileSync(kept, "utf8"));
  } catch {}
  const count = await countCodeLines(source);
  try {
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(kept, String(count));
  } catch {}
  return count;
}

type Comment = { start: number; end: number; loc: { start: { line: number } } };

export async function commentsIn(source: string): Promise<Comment[]> {
  return ((await babel.parsers["babel-ts"].parse(source, OPTIONS as never)) as { comments: Comment[] }).comments;
}

async function countCodeLines(source: string): Promise<number> {
  let bare = source;
  for (const { start, end } of [...(await commentsIn(source))].sort((a, b) => b.start - a.start)) bare = bare.slice(0, start) + bare.slice(end);
  const formatted = await format(bare, OPTIONS);
  return formatted.split("\n").filter((line) => line.trim() !== "").length;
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
    port.postMessage(await Promise.all(files.map(async (file) => [file, await codeLines(readFileSync(file, "utf8"))] as [string, number])));
    process.exit(0);
  });
}
