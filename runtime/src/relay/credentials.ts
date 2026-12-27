export const MIN_TOKEN_LENGTH = 40, TOKEN_START = "sk-ant-";
const TYPE_MAX = 8;
const TOKEN = new RegExp(`${TOKEN_START}[a-z]{2,${TYPE_MAX}}\\d{2}-[A-Za-z0-9_-]{${MIN_TOKEN_LENGTH},}`);
const TOKEN_START_MAX = TOKEN_START.length + TYPE_MAX + 3 + MIN_TOKEN_LENGTH - 1;
const TOKEN_START_TAIL = new RegExp(`^(?:[a-z]{0,${TYPE_MAX}}|[a-z]{2,${TYPE_MAX}}\\d(?:\\d(?:-.*)?)?)$`);
const possibleStart = (end: string) =>
  end.length <= TOKEN_START.length ? TOKEN_START.startsWith(end) : end.startsWith(TOKEN_START) && TOKEN_START_TAIL.test(end.slice(TOKEN_START.length));

export function pendingToken(suite: string): number | undefined {
  if (TOKEN.test(suite)) return undefined;
  for (let start = Math.max(0, suite.length - TOKEN_START_MAX); start < suite.length; start++) if (possibleStart(suite.slice(start))) return start;
  return undefined;
}

export const tokenByte = (octet: number) =>
  (octet >= 0x30 && octet <= 0x39) || (octet >= 0x41 && octet <= 0x5a) || (octet >= 0x61 && octet <= 0x7a) || octet === 0x5f || octet === 0x2d;

export const MASKED_TOKEN = "[jeton Claude masqué]";

const TOKENS = new RegExp(TOKEN.source, "g");
const STRUCTURES = /claudeAiOauth\\*"?\s*:\s*\{[^{}]*/g;
const VALUES = /((?:access|refresh)Token\\*"\s*:\s*\\*")[^"\\\s]{20,}/g;

const KNOWN_TOKENS: string[] = [];

export const MIN_VALUE_LENGTH = 8;

export function holdToken(value: string | undefined): void {
  const token = value?.trim();
  if (!token || token.length < MIN_VALUE_LENGTH) return;
  for (const shape of new Set([token, JSON.stringify(token).slice(1, -1)])) if (!KNOWN_TOKENS.includes(shape)) KNOWN_TOKENS.push(shape);
  KNOWN_TOKENS.sort((a, b) => b.length - a.length);
}

export function maskCredentials(text: string): { texte: string; masques: number } {
  let maskCount = 0;
  const mask = () => (maskCount++, MASKED_TOKEN);
  const withoutValue = KNOWN_TOKENS.reduce((remains, value) => (remains.includes(value) ? remains.replaceAll(value, mask) : remains), text);
  const masked = withoutValue.replace(TOKENS, mask).replace(STRUCTURES, (object) => object.replace(VALUES, (_, key: string) => `${key}${mask()}`));
  return { texte: masked, masques: maskCount };
}
