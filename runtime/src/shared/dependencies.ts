const DECLARATION = /(?:^|[.!?]\s+)(?:(?:[-*+]|\d+[.)])\s+)?(?:depends on|blocked by|waits for|after)\s+(#\d[^]*)/i;
const epicOf = (body: string) => Number(/^Epic: #(\d+)/m.exec(body)?.[1]);
export const dependsOn = (body: string): number[] => rawDependsOn(body).filter((n) => n !== epicOf(body));
const rawDependsOn = (body: string): number[] =>
  body.replace(/^\s*(```|~~~)[^]*?(^\s*\1|(?![^]))/gm, "").replace(/`[^`\n]*`/g, "").split("\n").filter((line) => !/^\s*>/.test(line)).flatMap((line) =>
    [...(DECLARATION.exec(line)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => Number(match[1])));
export const dependenciesOf = (body: string, blockedBy: readonly number[]): number[] => [...new Set([...dependsOn(body), ...blockedBy.filter((n) => n !== epicOf(body))])];
export const waitsFor = (body: string, blockedBy: readonly number[], open: ReadonlySet<number>): number[] => dependenciesOf(body, blockedBy).filter((n) => open.has(n));
