function rank(character: string | undefined): number {
  if (character === undefined) return 0;
  if (character === "~") return -1;
  return character.charCodeAt(0) + (/[A-Za-z]/.test(character) ? 0 : 256);
}

function comparePart(a: string, b: string): number {
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    const letter = (s: string, k: number) => k < s.length && !/\d/.test(s[k] ?? "");
    while (letter(a, i) || letter(b, j)) {
      const ra = letter(a, i) ? rank(a[i]) : 0;
      const rb = letter(b, j) ? rank(b[j]) : 0;
      if (ra !== rb) return ra < rb ? -1 : 1;
      if (letter(a, i)) i++;
      if (letter(b, j)) j++;
    }
    let textA = "", textB = "";
    while (i < a.length && /\d/.test(a[i] ?? "")) textA += a[i++];
    while (j < b.length && /\d/.test(b[j] ?? "")) textB += b[j++];
    textA = textA.replace(/^0+/, "");
    textB = textB.replace(/^0+/, "");
    if (textA.length !== textB.length) return textA.length < textB.length ? -1 : 1;
    if (textA !== textB) return textA < textB ? -1 : 1;
  }
  return 0;
}

function split(version: string): { epoque: number; amont: string; revision: string } {
  const colon = version.indexOf(":");
  const [epoque, remains] = colon === -1 ? [0, version] : [Number(version.slice(0, colon)) || 0, version.slice(colon + 1)];
  const dash = remains.lastIndexOf("-");
  return dash === -1 ? { epoque, amont: remains, revision: "" } : { epoque, amont: remains.slice(0, dash), revision: remains.slice(dash + 1) };
}

export function compareVersions(a: string, b: string): number {
  const partsA = split(a);
  const partsB = split(b);
  if (partsA.epoque !== partsB.epoque) return partsA.epoque < partsB.epoque ? -1 : 1;
  return comparePart(partsA.amont, partsB.amont) || comparePart(partsA.revision, partsB.revision);
}

export const VERSION = /^[0-9][A-Za-z0-9.+~]*$/;
