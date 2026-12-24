import { matchesGlob } from "node:path";

// The files a tool generates that the kitchen leaves out of the chef's approval, declared by the project in
// `.claude/brigade/projet.json` (`generatedFiles`): a list of globs from the repository root (`**/*.uid`).
// An entry that is not one is refused with its reason, and counts for nothing. `keep` turns a `-z` list of file names into those the approval looks at.
export const GENERATED_FILE = ".claude/brigade/projet.json";
const GLOB = /^(?=.)(?![/!\s])(?!.*(^|\/)\.\.(\/|$))/;
const WHY = "a glob from the repository root, with no leading / or ! and no ..";

export function readGeneratedFiles(text: string | null) {
  const declared = (() => { try { return JSON.parse(text ?? "{}")?.generatedFiles ?? []; } catch { return []; } })();
  const entries: unknown[] = [declared].flat();
  const globs = entries.filter((e): e is string => typeof e === "string" && GLOB.test(e));
  const refused = entries.filter((e) => !globs.includes(e as string)).map((e) => `${JSON.stringify(e)}: ${WHY}`);
  return { refused, keep: (names: string) => names.split("\0").filter((f) => f && !globs.some((g) => matchesGlob(f, g))) };
}

type Show = (clone: string, args: string[]) => Promise<string>;
export const generatedOn = async (git: Show, clone: string, base: string) => readGeneratedFiles(await git(clone, ["show", `origin/${base}:${GENERATED_FILE}`]).catch(() => null));
