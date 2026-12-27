export type Text = { path: string; text: string };
const MODULE = /(?<!\.d)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, TEST = /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
export const DOC = /\.(md|mdx|markdown|rst|txt)$/;
const EXPORT = /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|const\s+enum|const|let|var|class|type|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm;
export type Dead = { path: string; line: number; name: string; tests: string[] };

export function spotDeadCode(texts: Text[]): Dead[] {
  const exported = texts.filter(({ path }) => MODULE.test(path)).flatMap(({ path, text }) => [...text.matchAll(EXPORT)].map((found) => ({ path, name: found[1] ?? "", line: text.slice(0, found.index).split("\n").length })));
  const written = new Map<string, Map<string, number>>(exported.map(({ name }) => [name, new Map()]));
  for (const { path, text } of texts) if (!DOC.test(path)) for (const [name] of text.matchAll(/[A-Za-z_$][\w$]*/g)) written.get(name)?.set(path, (written.get(name)?.get(path) ?? 0) + 1);
  return exported.flatMap(({ path, line, name }): Dead[] => {
    const files = written.get(name) ?? new Map<string, number>(), elsewhere = [...files.keys()].filter((other) => other !== path);
    if ((files.get(path) ?? 0) > 1) return [];
    if (elsewhere.length === 0) return [{ path, line, name, tests: [] }];
    return TEST.test(path) || !elsewhere.every((other) => TEST.test(other)) ? [] : [{ path, line, name, tests: elsewhere.sort() }];
  }).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}
