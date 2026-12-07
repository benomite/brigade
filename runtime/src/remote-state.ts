// What an agent cannot read of the remote, the kitchen reads and puts in its prompt (#5390): no agent gets a GitHub token,
// and a ticket repository has no remote. The pull requests come from `gh pr list`, run by the kitchen with its own account.
import { TRUSTED, type Gh } from "./kitchen/github.ts";

type Pull = { number: number; title: string; state: string; isDraft: boolean; headRefName: string; baseRefName: string; mergedAt: string | null; authorAssociation: string };

// One line a pull request: its branches, and whether it is open, merged or closed.
const line = (pull: Pull): string =>
  `#${pull.number} ${pull.headRefName} → ${pull.baseRefName} : ${pull.state === "MERGED" ? `merged at ${pull.mergedAt}` : pull.state === "OPEN" && pull.isDraft ? "open (draft)" : pull.state.toLowerCase()} — ${pull.title}`;

// The pull requests an agent would have asked `gh` for. `branches` null: the open ones (the supervisor); else every one, open,
// merged or closed, of a trusted author only, whose head or base is one of those branches (a cook: its own and its epic's). A read that fails says why.
export async function pullsText(gh: Gh, repo: string, branches: string[] | null): Promise<string> {
  const listed = await gh(["pr", "list", "-R", repo, "--state", branches === null ? "open" : "all", "--limit", "100", "--json", "number,title,state,isDraft,headRefName,baseRefName,mergedAt,authorAssociation"]).then(
    (raw) => (JSON.parse(raw) as Pull[]).filter((pull) => TRUSTED.has(pull.authorAssociation) && (branches === null || branches.includes(pull.headRefName) || branches.includes(pull.baseRefName))),
    (error: Error) => `could not be read: ${error.message.slice(0, 200)}`,
  );
  return typeof listed === "string" ? listed : listed.map(line).join("\n") || "aucune";
}
