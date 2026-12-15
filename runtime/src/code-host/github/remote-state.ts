// What an agent cannot read of the remote, the kitchen reads and puts in its prompt: no agent gets a GitHub token,
// and a ticket repository has no remote. The pull requests come from `gh pr list`, run by the kitchen with its own account.
import { TRUSTED } from "../../shared/trust.ts";
import { type Gh } from "../../kitchen/github.ts";

type Pull = { number: number; title: string; state: string; draft: boolean; head: { ref: string }; base: { ref: string }; merged_at: string | null; updated_at?: string; author_association: string };

// One line a pull request: its branches, whether it is open, merged or closed, and when an open one last moved.
const line = (pull: Pull): string =>
  `#${pull.number} ${pull.head.ref} → ${pull.base.ref} : ${pull.merged_at ? `merged at ${pull.merged_at}` : `${pull.draft ? "open (draft)" : pull.state}${pull.state === "open" && pull.updated_at ? `, updated at ${pull.updated_at}` : ""}`} — ${pull.title}`;

// The pull requests an agent would have asked `gh` for. `branches` null: the open ones (the supervisor); else every one, open,
// merged or closed, of a trusted author only, whose head or base is one of those branches (a cook: its own and its epic's). A read that fails says why.
export async function pullsText(gh: Gh, repo: string, branches: string[] | null): Promise<string> {
  const listed = await gh(["api", `repos/${repo}/pulls?state=${branches === null ? "open" : "all"}&per_page=100`]).then(
    (raw) => (JSON.parse(raw) as Pull[]).filter((pull) => TRUSTED.has(pull.author_association) && (branches === null || branches.includes(pull.head.ref) || branches.includes(pull.base.ref))),
    (error: Error) => `could not be read: ${error.message.slice(0, 200)}`,
  );
  return typeof listed === "string" ? listed : listed.map(line).join("\n") || "aucune";
}
