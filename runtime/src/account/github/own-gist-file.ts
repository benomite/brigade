import type { Gh } from "../../code-host/index.ts";
import { readLocal } from "./publication.ts";

const NOT_MODIFIED = /HTTP 304/;

export function ownGistFile(root: string, gh: Gh, file: string): () => Promise<string | undefined> {
  let kept: { gist: string; etag: string; body: string } | null = null;
  return async () => {
    const { gist } = readLocal(root);
    if (gist === null) return undefined;
    const condition = kept?.gist === gist ? ["-H", `If-None-Match: ${kept.etag}`] : [];
    let output: string;
    try {
      output = await gh(["api", "-i", ...condition, `/gists/${gist}`]);
    } catch (error) {
      if (kept === null || condition.length === 0 || !NOT_MODIFIED.test((error as Error).message)) {
        kept = null;
        throw error;
      }
      return contentOf(kept.body, file);
    }
    const end = output.search(/\r?\n\r?\n/);
    const head = end === -1 ? "" : output.slice(0, end);
    const body = end === -1 ? output : output.slice(end).replace(/^\r?\n\r?\n/, "");
    const etag = /^etag:\s*(.+?)\s*$/im.exec(head)?.[1];
    kept = etag === undefined ? null : { gist, etag, body };
    return contentOf(body, file);
  };
}

function contentOf(body: string, file: string): string | undefined {
  const content = (JSON.parse(body) as { files?: Record<string, { content?: unknown } | null> }).files?.[file]?.content;
  return typeof content === "string" ? content : undefined;
}
