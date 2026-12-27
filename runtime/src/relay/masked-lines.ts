import { MASKED_TOKEN, pendingToken, tokenByte } from "./credentials.ts";

export const MAX_WAIT = 1 << 20;

export type MaskedLines = {
  recevoir(piece: Buffer): void;
  vider(): void;
};

function cutAt(wait: Buffer): { coupe: number; dansUnJeton: boolean } {
  const end = wait.length;
  let suite = end;
  while (suite > 0 && tokenByte(wait[suite - 1] ?? 0)) suite--;
  if (suite === 0) return { coupe: pendingToken(wait.toString("latin1")) ?? end, dansUnJeton: true };
  if (suite < end) return { coupe: suite, dansUnJeton: false };
  let last = end - 1;
  while (last > 0 && ((wait[last] ?? 0) & 0xc0) === 0x80) last--;
  const head = wait[last] ?? 0;
  const length = head >= 0xf0 ? 4 : head >= 0xe0 ? 3 : head >= 0xc0 ? 2 : 1;
  return { coupe: end - last < length ? last : end, dansUnJeton: false };
}

export function maskedLines(mask: (text: string) => string, write: (text: string) => void, bound = MAX_WAIT): MaskedLines {
  let wait: Buffer[] = [], size = 0;
  let currentToken = false;
  const exit = (bytes: Buffer, inToken = false) => {
    let start = 0;
    if (currentToken) {
      while (start < bytes.length && tokenByte(bytes[start] ?? 0)) start++;
      if (start === bytes.length && inToken) return;
      currentToken = false;
    }
    if (start === bytes.length) return;
    const text = mask(bytes.subarray(start).toString());
    if (inToken) currentToken = text.endsWith(MASKED_TOKEN);
    write(text);
  };
  const keep = (remains: Buffer) => {
    wait = remains.length === 0 ? [] : [remains];
    size = remains.length;
  };
  return {
    recevoir(piece) {
      const line = piece.lastIndexOf(0x0a) + 1;
      if (line > 0) {
        exit(Buffer.concat([...wait, piece.subarray(0, line)]));
        keep(piece.subarray(line));
      } else if (piece.length > 0) {
        wait.push(piece);
        size += piece.length;
      }
      if (size < bound) return;
      const all = Buffer.concat(wait);
      const { coupe: cut, dansUnJeton: inToken } = cutAt(all);
      exit(all.subarray(0, cut), inToken);
      keep(all.subarray(cut));
    },
    vider() {
      exit(Buffer.concat(wait));
      keep(Buffer.alloc(0));
    },
  };
}
