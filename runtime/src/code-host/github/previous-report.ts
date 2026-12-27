import { inert } from "../../design/index.ts";
import { branchOf, issueOfBranch } from "./github.ts";
import { TRUSTED } from "../../shared/index.ts";
import { type Gh } from "./gh.ts";

type Context = { gh: Gh; repo: string; mask: (raw: string) => string; log: (line: string) => void };
type RawPr = { body: string | null; author_association: string; user: { login: string } | null; head: { ref: string; repo: { full_name: string } | null } };

export async function previousReport({ gh, repo, mask, log }: Context, issue: number, pr: number): Promise<string> {
  try {
    const raw = JSON.parse(await gh(["api", `repos/${repo}/pulls/${pr}`])) as RawPr;
    if (issueOfBranch(raw.head.ref) !== String(issue) || raw.head.repo?.full_name.toLowerCase() !== repo.toLowerCase()) {
      return (log(`#${issue} its previous report is not given: PR #${pr} is not headed by ${branchOf(issue)} in ${repo}`), "");
    }
    const kitchen = TRUSTED.has(raw.author_association) ? "" : await gh(["api", "user", "--jq", ".login"]).then((out) => out.trim(), () => "");
    if (!TRUSTED.has(raw.author_association) && (kitchen === "" || raw.user?.login !== kitchen)) {
      return (log(`#${issue} its previous report is not given: PR #${pr} was opened by an author who is not trusted`), "");
    }
    const report = inert(mask(raw.body ?? "")).trim().replace(new RegExp(`^(?:Closes|Part of) (?:#|\\S*/)${issue}\\b\\s*`), "");
    return report === "" ? "" : `\`\`\`\`\n${report.replaceAll("````", "` ` ` `")}\n\`\`\`\``;
  } catch (error) {
    return (log(`#${issue} its previous report could not be read — ${(error as Error).message}`), "");
  }
}
