// What the closing reads of the project's clone, its base fetched (git reading commands only): the latest merges with the lines each added and removed, and the base's text files.
import type { Git } from "../worktree-git.ts";
import type { Text } from "./dead-code.ts";
export type Merge = { sha: string; at: string; added: number; removed: number };
const MAX_SIZE = 1_000_000, BATCH = 32 * 1024 * 1024; // a larger file is generated, not code to tidy; the kitchen's git refuses more than 64 MB of output

// The first-parent commits of the base, most recent first, whatever the merge method; lines counted against the first parent.
export async function readMerges(git: Git, clone: string, base: string): Promise<Merge[]> {
  const out = await git(clone, ["log", "--first-parent", "-n", "100", "--diff-merges=first-parent", "-M", "--numstat", "--no-show-signature", "--format=%x00%H%x09%cI", `origin/${base}`]);
  return out.split("\0").slice(1).map((block): Merge => {
    const [header = "", ...stats] = block.split("\n"), [sha = "", at = ""] = header.split("\t");
    const sum = (column: 1 | 2) => stats.reduce((total, stat) => total + (Number(/^(\d+|-)\t(\d+|-)\t/.exec(stat)?.[column]) || 0), 0);
    return { sha, at, added: sum(1), removed: sum(2) };
  });
}

export async function readTexts(git: Git, clone: string, sha: string): Promise<Text[]> {
  const files = (await git(clone, ["ls-tree", "-r", "-l", "-z", sha])).split("\0").flatMap((line) => { // `<mode> blob <sha> <size>\t<path>`
    const [meta = "", path = ""] = line.split("\t"), [mode, type, object = "", size] = meta.split(/ +/);
    return type === "blob" && mode !== "120000" && Number(size) <= MAX_SIZE ? [{ path, object, size: Number(size) }] : [];
  });
  const batches: Array<typeof files> = [];
  let weight = 0;
  for (const file of files) {
    if (batches.length === 0 || weight + file.size > BATCH) (batches.push([]), (weight = 0));
    batches.at(-1)?.push(file);
    weight += file.size;
  }
  const texts: Text[] = [];
  for (const batch of batches) {
    const out = Buffer.from(await git(clone, ["cat-file", "--batch"], `${batch.map(({ object }) => object).join("\n")}\n`, true), "latin1");
    let cursor = 0; // `<sha> blob <size>\n<content>\n`, byte for byte
    for (const { path, object } of batch) {
      const end = out.indexOf(10, cursor), [, type, size] = out.subarray(cursor, Math.max(end, cursor)).toString().split(" ");
      if (end < 0 || type !== "blob") throw new Error(`git cat-file: “${path}” (${object}) cannot be read`);
      const content = out.subarray(end + 1, end + 1 + Number(size));
      cursor = end + 2 + Number(size);
      if (!content.includes(0)) texts.push({ path, text: content.toString("utf8") }); // a null byte: not text
    }
  }
  return texts;
}
