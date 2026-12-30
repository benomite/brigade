import { matchesGlob } from "node:path";
import { attempt } from "./read-json.ts";

export const GENERATED_FILE = ".claude/brigade/projet.json";
const GLOB = /^(?=.)(?![/!\s])(?!.*(^|\/)\.\.(\/|$))/;
const WHY = "a glob from the repository root, with no leading / or ! and no ..";

export function readGeneratedFiles(text: string | null) {
  const declared = attempt(() => JSON.parse(text ?? "{}")?.generatedFiles ?? [], []);
  const entries: unknown[] = [declared].flat();
  const globs = entries.filter((e): e is string => typeof e === "string" && GLOB.test(e));
  const refused = entries.filter((e) => !globs.includes(e as string)).map((e) => `${JSON.stringify(e)}: ${WHY}`);
  return { refused, keep: (names: string) => names.split("\0").filter((f) => f && !globs.some((g) => matchesGlob(f, g))) };
}

type Show = (clone: string, args: string[]) => Promise<string>;
export const generatedOn = async (git: Show, clone: string, base: string) => readGeneratedFiles(await git(clone, ["show", `origin/${base}:${GENERATED_FILE}`]).catch(() => null));
