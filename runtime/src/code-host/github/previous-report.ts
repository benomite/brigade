// A ticket sent back is cooked again with the report of its last delivery: the description of its own pull
// request, so that the next cook writes one complete report for the whole delivery instead of its correction alone.
// Only the pull request headed by the ticket's own branch in this repository, opened by a trusted author or by the
// kitchen itself, is read; its secrets are masked and its Brigade markers made inert, as in every text the kitchen hands on.
import { inert } from "../../chef-approval.ts";
import { branchOf } from "./github.ts";
import { TRUSTED } from "../../shared/trust.ts";
import { type Gh } from "../../kitchen/github.ts";

type Context = { gh: Gh; repo: string; mask: (raw: string) => string; log: (line: string) => void };
type RawPr = { body: string | null; author_association: string; user: { login: string } | null; head: { ref: string; repo: { full_name: string } | null } };

// The previous report as the cook reads it, fenced as data; "" when there is none to give.
export async function previousReport({ gh, repo, mask, log }: Context, issue: number, pr: number): Promise<string> {
  try {
    const raw = JSON.parse(await gh(["api", `repos/${repo}/pulls/${pr}`])) as RawPr;
    if (raw.head.ref !== branchOf(issue) || raw.head.repo?.full_name.toLowerCase() !== repo.toLowerCase()) {
      log(`#${issue} its previous report is not given: PR #${pr} is not headed by ${branchOf(issue)} in ${repo}`);
      return "";
    }
    // The kitchen's own account may not be a writer of the repository (a bot): its pull requests are trusted all the same.
    const kitchen = TRUSTED.has(raw.author_association) ? "" : await gh(["api", "user", "--jq", ".login"]).then((out) => out.trim(), () => "");
    if (!TRUSTED.has(raw.author_association) && (kitchen === "" || raw.user?.login !== kitchen)) {
      log(`#${issue} its previous report is not given: PR #${pr} was opened by an author who is not trusted`);
      return "";
    }
    const report = inert(mask(raw.body ?? "")).trim().replace(new RegExp(`^(?:Closes|Part of) #${issue}\\b\\s*`), "");
    return report === "" ? "" : `\`\`\`\`\n${report.replaceAll("````", "` ` ` `")}\n\`\`\`\``;
  } catch (error) {
    log(`#${issue} its previous report could not be read — ${(error as Error).message}`);
    return "";
  }
}
