// The tickets this one waits for: every #N after a declaration ("depends on", "blocked by", "waits for", "after" opening a line, after a list marker
// or a sentence), plus GitHub's own "blocked by" links. Code, fenced blocks and quotes only describe: they declare nothing.
const DECLARATION = /(?:^|[.!?]\s+)(?:(?:[-*+]|\d+[.)])\s+)?(?:depends on|blocked by|waits for|after)\s+(#\d[^]*)/i;
export const dependsOn = (body: string): number[] =>
  body.replace(/^\s*(```|~~~)[^]*?(^\s*\1|(?![^]))/gm, "").replace(/`[^`\n]*`/g, "").split("\n").filter((line) => !/^\s*>/.test(line)).flatMap((line) =>
    [...(DECLARATION.exec(line)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => Number(match[1])));
// What one declares, its body's and GitHub's "blocked by" links (open ones only: the caller passes them), then those still
// open (#4837). The kitchen and the app both read dependencies here.
export const dependenciesOf = (body: string, blockedBy: readonly number[]): number[] => [...new Set([...dependsOn(body), ...blockedBy])];
export const waitsFor = (body: string, blockedBy: readonly number[], open: ReadonlySet<number>): number[] => dependenciesOf(body, blockedBy).filter((n) => open.has(n));
