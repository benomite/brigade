// The files a tool generates that the kitchen leaves out of the chef's approval, declared by the project in
// `.claude/brigade/projet.json` (`generatedFiles`): a list of patterns. `*` is any run of characters but `/`, `**` any run, `?` one character but `/`;
// a pattern with no `/` matches the file name at any depth. An entry that is not a pattern is refused with its reason, and counts for nothing.
export const GENERATED_FILE = ".claude/brigade/projet.json";
export type GeneratedFiles = { patterns: string[]; refused: Array<{ entry: unknown; reason: string }> };

const reasonOf = (entry: unknown): string | null => {
  if (typeof entry !== "string") return "an entry is a string";
  if (entry.trim() === "") return "an entry is not empty";
  if (entry.includes("\0") || entry.includes("\n")) return "an entry is one line of plain text";
  if (entry.startsWith("/") || entry.startsWith("!")) return "an entry is relative to the repository, and does not start with `/` or `!`";
  if (entry.split("/").includes("..")) return "an entry has no `..`";
  return null;
};

export function readGeneratedFiles(text: string | null): GeneratedFiles {
  const none: GeneratedFiles = { patterns: [], refused: [] };
  let declared: unknown;
  try { declared = (JSON.parse(text ?? "{}") as { generatedFiles?: unknown } | null)?.generatedFiles; } catch { return none; }
  if (declared === undefined) return none;
  if (!Array.isArray(declared)) return { patterns: [], refused: [{ entry: declared, reason: "`generatedFiles` is a list of strings" }] };
  const out: GeneratedFiles = { patterns: [], refused: [] };
  for (const entry of declared) {
    const reason = reasonOf(entry);
    if (reason === null) out.patterns.push(entry as string); else out.refused.push({ entry, reason });
  }
  return out;
}

const regexOf = (pattern: string): RegExp => {
  const body = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*|\*|\?/g, (one) => (one === "**" ? ".*" : one === "*" ? "[^/]*" : "[^/]"));
  return new RegExp(`^${pattern.includes("/") ? "" : "(?:.*/)?"}${body}$`, "s");
};

export const isGenerated = (patterns: readonly string[], file: string): boolean => patterns.some((pattern) => regexOf(pattern).test(file));
