// The tickets this one waits for: every #N after a declaration ("depends on", "blocked by", "waits for", "after" opening a line, after a list marker
// or a sentence), plus GitHub's own "blocked by" links. Code, fenced blocks and quotes only describe: they declare nothing.
const DECLARATION = /(?:^|[.!?]\s+)(?:(?:[-*+]|\d+[.)])\s+)?(?:depends on|blocked by|waits for|after)\s+(#\d[^]*)/i;
// A ticket never waits for the epic it belongs to (`Epic: #N`): the epic closes only once its tickets are served.
export const dependsOn = (body: string): number[] => {
  const epic = Number(/^Epic: #(\d+)/m.exec(body)?.[1]);
  return rawDependsOn(body).filter((n) => n !== epic);
};
const rawDependsOn = (body: string): number[] =>
  body.replace(/^\s*(```|~~~)[^]*?(^\s*\1|(?![^]))/gm, "").replace(/`[^`\n]*`/g, "").split("\n").filter((line) => !/^\s*>/.test(line)).flatMap((line) =>
    [...(DECLARATION.exec(line)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => Number(match[1])));
// What one declares, its body's and GitHub's "blocked by" links (open ones only: the caller passes them), then those still
// open. The kitchen and the app both read dependencies here.
export const dependenciesOf = (body: string, blockedBy: readonly number[]): number[] => {
  const epic = Number(/^Epic: #(\d+)/m.exec(body)?.[1]);
  return [...new Set([...dependsOn(body), ...blockedBy.filter((n) => n !== epic)])];
};
export const waitsFor = (body: string, blockedBy: readonly number[], open: ReadonlySet<number>): number[] => dependenciesOf(body, blockedBy).filter((n) => open.has(n));
