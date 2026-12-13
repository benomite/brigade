// A closing ticket only removes code: its pull request that adds as many lines as it removes, or more, is not merged.
import type { Gh } from "./kitchen/github.ts";
import { isClosing } from "./shared/closing.ts";

// The refusal to give the cook, or null: not a closing ticket, or a pull request that removes more than it adds.
export async function closingGrowth(gh: Gh, repo: string, issue: { number: number; title: string }, pr: number): Promise<string | null> {
  const body = (JSON.parse(await gh(["api", `repos/${repo}/issues/${issue.number}`])) as { body?: string | null }).body;
  if (!isClosing({ title: issue.title, body })) return null;
  const { additions, deletions } = JSON.parse(await gh(["api", `repos/${repo}/pulls/${pr}`])) as { additions: number; deletions: number };
  return additions < deletions ? null : `a closing ticket only removes code, and this pull request adds ${additions} lines and removes ${deletions}: remove more than it adds (dead code, duplicated passages factored into one place)`;
}
