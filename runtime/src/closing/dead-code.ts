// The dead code the closing spots: a named export of a TypeScript or JavaScript module that nothing else names. Text searched in text,
// on the side of the living: a name its own file reuses, or another file writes (even in a comment), is not dead. It spots, it does not judge.
export type Text = { path: string; text: string };
const MODULE = /(?<!\.d)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, TEST = /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
export const DOC = /\.(md|mdx|markdown|rst|txt)$/; // being described is not being called
const EXPORT = /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|const\s+enum|const|let|var|class|type|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm;
// `tests`: the test files that alone reference it; empty: nothing does.
export type Dead = { path: string; line: number; name: string; tests: string[] };

export function spotDeadCode(texts: Text[]): Dead[] {
  const exported = texts.filter(({ path }) => MODULE.test(path)).flatMap(({ path, text }) => [...text.matchAll(EXPORT)].map((found) => ({ path, name: found[1] ?? "", line: text.slice(0, found.index).split("\n").length })));
  const written = new Map<string, Map<string, number>>(exported.map(({ name }) => [name, new Map()])); // per exported name, how many times each file writes it
  for (const { path, text } of texts) if (!DOC.test(path)) for (const [name] of text.matchAll(/[A-Za-z_$][\w$]*/g)) written.get(name)?.set(path, (written.get(name)?.get(path) ?? 0) + 1);
  return exported.flatMap(({ path, line, name }): Dead[] => {
    const files = written.get(name) ?? new Map<string, number>(), elsewhere = [...files.keys()].filter((other) => other !== path);
    if ((files.get(path) ?? 0) > 1) return []; // its declaration writes it once: beyond that, its own file uses it
    if (elsewhere.length === 0) return [{ path, line, name, tests: [] }];
    return TEST.test(path) || !elsewhere.every((other) => TEST.test(other)) ? [] : [{ path, line, name, tests: elsewhere.sort() }];
  }).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}
