// The design review's limits (spec 8.3): the kitchen checks a delivery against them and the app checks what it shows
// against them. Web APIs only: the app imports this file too.
export const LIMITS = {
  imageBytes: 1_048_576, // a PNG file
  reviewBytes: 1_048_576, // review.json and sketches.json
  audioBytes: 2_097_152, // an audio sample of a review (no size is known: the simplest limit, a short clip)
  screens: 12,
  proofSeconds: 600, // the pass's run of a review's tool, each side of it (no size is known for a render or an audio proof: the simplest limit)
  setupSeconds: 1_800, // the project's own setup of a folder (an engine, packages, a build), run once per base then reused: it may take longer than a tool
  text: 2_000, // each text of the files, and the part of a ticket's criteria the app shows
  side: 4_096, // a PNG's width or height, in pixels (read from its header)
} as const;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Why these bytes are no image the reviewer may be shown, or `null`. Only the signature and the IHDR header (at byte 8)
// are read: the size is known before anything decodes the image.
export function pngProblem(bytes: Uint8Array): string | null {
  if (bytes.length > LIMITS.imageBytes) return "larger than 1 MB";
  if (bytes.length < 24 || !SIGNATURE.every((byte, i) => bytes[i] === byte)) return "not a PNG image";
  const at = (i: number) => (((bytes[i] as number) << 24) | ((bytes[i + 1] as number) << 16) | ((bytes[i + 2] as number) << 8) | (bytes[i + 3] as number)) >>> 0;
  if (at(8) !== 13 || String.fromCharCode(bytes[12] as number, bytes[13] as number, bytes[14] as number, bytes[15] as number) !== "IHDR") return "not a PNG image: no header";
  const [width, height] = [at(16), at(20)];
  if (width < 1 || height < 1 || width > LIMITS.side || height > LIMITS.side) return `a PNG of ${width}x${height} pixels: each side from 1 to ${LIMITS.side}`;
  return null;
}

// Characters that hide, or that change what is read: control characters, invisible and zero-width ones, direction changes, line
// separators, variation selectors (but the emoji ones), tag characters. A new line and a tab are plain.
const RANGES: [number, number][] = [[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164], [0xfe00, 0xfe0d], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xfffb], [0xe0000, 0xe0fff]];
const hex = (n: number) => `\\u{${n.toString(16)}}`;
const MISLEADING = new RegExp(`[${RANGES.map(([from, to]) => `${hex(from)}-${hex(to)}`).join("")}]`, "gu");
const code = (char: string) => `U+${(char.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0")}`;

// The first such character of a text, or `null`: files with one are refused.
export const misleading = (text: string): string | null => {
  const found = new RegExp(MISLEADING.source, "u").exec(text);
  return found === null ? null : code(found[0]);
};
// The text with each such character written out (`<U+200B>`): for what is shown but not refused.
export const visible = (text: string): string => text.replace(MISLEADING, (char) => `<${code(char)}>`);
