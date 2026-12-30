export const LIMITS = {
  imageBytes: 1_048_576,
  reviewBytes: 1_048_576,
  audioBytes: 2_097_152,
  screens: 12,
  proofSeconds: 600,
  setupSeconds: 1_800,
  text: 2_000,
  side: 4_096,
  diagramBytes: 32_768,
  parts: 6,
  links: 48,
  answers: 6,
  line: 200,
  answer: 60,
} as const;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function pngProblem(bytes: Uint8Array): string | null {
  if (bytes.length > LIMITS.imageBytes) return "larger than 1 MB";
  if (bytes.length < 24 || !SIGNATURE.every((byte, i) => bytes[i] === byte)) return "not a PNG image";
  const at = (i: number) => (((bytes[i] as number) << 24) | ((bytes[i + 1] as number) << 16) | ((bytes[i + 2] as number) << 8) | (bytes[i + 3] as number)) >>> 0;
  if (at(8) !== 13 || String.fromCharCode(bytes[12] as number, bytes[13] as number, bytes[14] as number, bytes[15] as number) !== "IHDR") return "not a PNG image: no header";
  const [width, height] = [at(16), at(20)];
  if (width < 1 || height < 1 || width > LIMITS.side || height > LIMITS.side) return `a PNG of ${width}x${height} pixels: each side from 1 to ${LIMITS.side}`;
  return null;
}

const RANGES: [number, number][] = [[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164], [0xfe00, 0xfe0d], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xfffb], [0xe0000, 0xe0fff]];
const hex = (n: number) => `\\u{${n.toString(16)}}`;
const MISLEADING = new RegExp(`[${RANGES.map(([from, to]) => `${hex(from)}-${hex(to)}`).join("")}]`, "gu");
const code = (char: string) => `U+${(char.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0")}`;

export const misleading = (text: string): string | null => {
  const found = new RegExp(MISLEADING.source, "u").exec(text);
  return found === null ? null : code(found[0]);
};
export const visible = (text: string): string => text.replace(MISLEADING, (char) => `<${code(char)}>`);

export const textProblem = (text: string): string | null => {
  if (text.length > LIMITS.text) return `a text of ${text.length} characters: at most ${LIMITS.text}`;
  const hidden = misleading(text);
  return hidden === null ? null : `a text has the hidden character ${hidden}`;
};
