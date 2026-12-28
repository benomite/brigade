const EXPORT = /^export ([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const REFERENCE = /\$(?:\{(\w+)\}|(\w+))/g;

export const exportLines = (output: string): string[] => output.split("\n").map((line) => line.trim()).filter((line) => EXPORT.test(line));

export function withExports(env: NodeJS.ProcessEnv, lines: string[]): NodeJS.ProcessEnv {
  const exported = { ...env };
  for (const [, name = "", raw = ""] of lines.map((line) => EXPORT.exec(line) ?? [])) {
    exported[name] = /^'[^']*'$/.test(raw) ? raw.slice(1, -1) : raw.replace(/^"(.*)"$/, "$1").replace(REFERENCE, (_, braced?: string, bare?: string) => exported[braced ?? bare ?? ""] ?? "");
  }
  return exported;
}
