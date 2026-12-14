// The duplicates the closing spots: identical lines of code in a row, in two places. Text compared to text: neither indentation, nor blank
// lines, nor comments, nor lines of pure punctuation count. It spots, it does not judge.
import type { Text } from "./dead-code.ts";
const MIN = 8; // below this, two identical passages are not a duplicate
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|bash|sql|css|scss|html|vue|svelte)$/;
const isCode = (clean: string) => /[\p{L}\p{N}]/u.test(clean) && !/^(\/\/|\/\*|\*( |\/|$)|#( |!|$)|-- |<!--)/.test(clean);
type Passage = { path: string; start: number; end: number }; // lines counting from 1
export type Duplicate = { lines: number; passages: [Passage, Passage] };
type Place = { file: { path: string; lines: Array<{ number: number; text: number }>; covered: Set<number> }; at: number };

// The duplicates, the longest first. A passage copied three times makes two: each copy is given once, against the first.
export function spotDuplicates(texts: Text[]): Duplicate[] {
  const known = new Map<string, number>();
  const files = texts.filter(({ path }) => CODE.test(path)).map(({ path, text }) => ({ path, covered: new Set<number>(), lines: text.split("\n").flatMap((raw, index) => (isCode(raw.trim()) ? [{ number: index + 1, text: known.get(raw.trim()) ?? (known.set(raw.trim(), known.size), known.size - 1) }] : [])) }));
  const run = ({ file, at }: Place) => file.lines.slice(at, at + MIN).map(({ text }) => text).join(" "), runs = new Map<string, Place[]>();
  for (const file of files) for (let at = 0; at + MIN <= file.lines.length; at++) runs.set(run({ file, at }), [...(runs.get(run({ file, at })) ?? []), { file, at }]);
  const found: Duplicate[] = [], passage = ({ file, at }: Place, length: number): Passage => ({ path: file.path, start: file.lines[at]?.number ?? 0, end: file.lines[at + length - 1]?.number ?? 0 });
  for (const file of files) {
    for (let at = 0; at + MIN <= file.lines.length; at++) {
      if (file.covered.has(at)) continue; // already given as the copy of a passage seen earlier
      const apart = (other: Place, length: number) => other.file !== file || Math.abs(other.at - at) >= length; // within one file, passages do not overlap
      const other = runs.get(run({ file, at }))?.find((place) => apart(place, MIN));
      if (other === undefined) continue;
      let length = MIN;
      while (apart(other, length + 1) && file.lines[at + length] !== undefined && file.lines[at + length]?.text === other.file.lines[other.at + length]?.text) length++;
      for (let step = 0; step < length; step++) (file.covered.add(at + step), other.file.covered.add(other.at + step));
      found.push({ lines: length, passages: [passage({ file, at }, length), passage(other, length)] });
      at += length - 1;
    }
  }
  return found.sort((a, b) => b.lines - a.lines || a.passages[0].path.localeCompare(b.passages[0].path) || a.passages[0].start - b.passages[0].start);
}
