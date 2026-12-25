// The code host, GitLab's: branches and merge requests of a gitlab.com project, through the transport `code-host/gitlab/api.ts` (the words are in `host.ts`).
// The CI half (pipelines, jobs, logs) is `checks.ts`.
import { inert } from "../../chef-approval.ts";
import type { PullRequest } from "../../kitchen/decide.ts";
import { linksOf } from "../links.ts";
import type { Gl } from "./api.ts";
import type { CodeHost } from "../host.ts";
import { branchOf, issueOfBranch } from "../github/github.ts";
import { baseFacts, checksOf, gitlabCi, hasRun, resultOf, whatFailed } from "./checks.ts";
import { failedJobsOf, latestPerSource, pipelinesOf } from "./ci.ts";

type Mr = { iid: number; title: string; state: string; draft?: boolean; description: string | null; source_branch: string; target_branch: string; sha?: string; merged_at: string | null; created_at: string; updated_at?: string; has_conflicts?: boolean; source_project_id?: number; target_project_id?: number; author?: { username: string } | null; web_url?: string };
// Where the tickets of the delivered branches live, when it is not this project: the URL a ticket's number is appended to (`https://github.com/o/r/issues/`).
export type TicketsAt = string | undefined;
const WRITER = 30; // GitLab's access level of a Developer: who may write to the project

// The first line of a delivery's description: the ticket it closes or is part of. On the same project `#N` is GitLab's own link; elsewhere the ticket's full URL.
export const ticketRef = (issue: number, at: TicketsAt) => (at === undefined ? `#${issue}` : `${at.replace(/\/*$/, "/")}${issue}`);
export const descriptionOf = (issue: number, report: string, at: TicketsAt): string => {
  const text = inert(report.trim());
  // A cook that says its delivery is partial (a line `Part of #N`) does not close its ticket.
  return `${new RegExp(`^Part of #${issue}\\s*$`, "m").test(text) ? "Part of" : "Closes"} ${ticketRef(issue, at)}${text === "" ? "" : `\n\n${text}`}\n`;
};
// The epic's pull request closes the epic's ticket: its first line `Closes #N` names it by its full URL when the tickets live elsewhere.
export const epicBody = (epic: number, body: string, at: TicketsAt): string => body.replace(new RegExp(`^Closes #${epic}\\b`), `Closes ${ticketRef(epic, at)}`);
const stripRef = (body: string, issue: number) => body.replace(new RegExp(`^(?:Closes|Part of) (?:#|\\S*/)${issue}\\b\\s*`), "");

// The open merge requests of the kitchen's branches, in this project. Their checks are filled in by `openDeliveries`; here `none`.
export const deliveriesOf = (mrs: Mr[]): PullRequest[] => mrs.flatMap((mr) => {
  const issue = issueOfBranch(mr.source_branch);
  if (issue === undefined || mr.source_project_id !== mr.target_project_id) return [];
  return [{ number: mr.iid, issue: Number(issue), conflicting: mr.has_conflicts === true, branch: mr.source_branch, head: mr.sha, checks: "none" as const, failing: [] }];
});
// Each with the verdict of its head's pipelines (`checksOf`): a delivery without one is never judged.
export const openDeliveries = async (gl: Gl, repo: string): Promise<PullRequest[]> => Promise.all(deliveriesOf((await gl.pages({ path: gl.project(repo, "/merge_requests"), query: { state: "opened", scope: "all" } })) as Mr[]).map(async (delivery) => {
  if (delivery.head === undefined) return delivery;
  const pipelines = await pipelinesOf(gl, repo, { sha: delivery.head });
  const failed = (await Promise.all(latestPerSource(pipelines).filter((one) => one.status === "failed").map((one) => failedJobsOf(gl, repo, one.id)))).flat().map((job) => job.name);
  return { ...delivery, ...checksOf(pipelines, failed) };
}));

// Whose merge requests the kitchen reads: the project's writers (Developer and above) and the account the kitchen acts as.
const writers = async (gl: Gl, repo: string): Promise<Set<string>> => {
  const members = (await gl.pages({ path: gl.project(repo, "/members/all") })) as Array<{ username: string; access_level: number }>;
  return new Set([...members.filter((one) => one.access_level >= WRITER).map((one) => one.username), (await gl.user()).username]);
};

// One line a merge request: its branches, whether it is open, merged or closed, and when an open one last moved.
const line = (mr: Mr): string =>
  `!${mr.iid} ${mr.source_branch} → ${mr.target_branch} : ${mr.state === "merged" ? `merged at ${mr.merged_at}` : `${mr.draft ? "open (draft)" : mr.state === "opened" ? "open" : mr.state}${mr.state === "opened" && mr.updated_at ? `, updated at ${mr.updated_at}` : ""}`} — ${mr.title}`;
// The merge requests an agent would have asked for. `branches` null: the open ones (the supervisor); else every one of a writer only, whose head or base is one of those branches (a cook: its own and its epic's). A read that fails says why.
export async function pullsText(gl: Gl, repo: string, branches: string[] | null): Promise<string> {
  try {
    const trusted = await writers(gl, repo);
    const listed = ((await gl.pages({ path: gl.project(repo, "/merge_requests"), query: { state: branches === null ? "opened" : "all", scope: "all" } })) as Mr[]).filter((mr) => mr.author != null && trusted.has(mr.author.username) && (branches === null || branches.includes(mr.source_branch) || branches.includes(mr.target_branch)));
    return listed.map(line).join("\n") || "aucune";
  } catch (error) { return `could not be read: ${(error as Error).message.slice(0, 200)}`; }
}

// The report of a ticket's previous delivery, as the cook reads it, fenced as data; "" when there is none to give. Only the merge request headed by the ticket's own branch in this project, opened by a writer or by the kitchen, is read.
export async function previousReport({ gl, repo, mask, log }: { gl: Gl; repo: string; mask: (raw: string) => string; log: (line: string) => void }, issue: number, mr: number): Promise<string> {
  try {
    const raw = (await gl.call({ path: gl.project(repo, `/merge_requests/${mr}`) })) as Mr;
    if (issueOfBranch(raw.source_branch) !== String(issue) || raw.source_project_id !== raw.target_project_id) {
      log(`#${issue} its previous report is not given: !${mr} is not headed by ${branchOf(issue)} in ${repo}`);
      return "";
    }
    if (raw.author == null || !(await writers(gl, repo)).has(raw.author.username)) {
      log(`#${issue} its previous report is not given: !${mr} was opened by an author who is not trusted`);
      return "";
    }
    const report = stripRef(inert(mask(raw.description ?? "")).trim(), issue);
    return report === "" ? "" : `\`\`\`\`\n${report.replaceAll("````", "` ` ` `")}\n\`\`\`\``;
  } catch (error) {
    log(`#${issue} its previous report could not be read — ${(error as Error).message}`);
    return "";
  }
}

export function gitlabCodeHost(gl: Gl, repo: string, ticketsAt?: TicketsAt): CodeHost {
  const links = linksOf("gitlab", repo);
  const mrPath = (mr: number, rest = "") => gl.project(repo, `/merge_requests/${mr}${rest}`);
  const get = async (mr: number) => (await gl.call({ path: mrPath(mr) })) as Mr;
  const open = async (head: string) => ((await gl.call({ path: gl.project(repo, "/merge_requests"), query: { source_branch: head, state: "opened" } })) as Mr[])[0];
  const create = (head: string, base: string, title: string, description: string) => gl.call({ method: "POST", path: gl.project(repo, "/merge_requests"), body: { source_branch: head, target_branch: base, title, description, remove_source_branch: true } }) as Promise<Mr>;
  return {
    createBranch: async (name, from) => {
      await gl.call({ method: "POST", path: gl.project(repo, "/repository/branches"), query: { branch: name, ref: from } }).catch((error: Error) => { if (!/already exists/i.test(error.message)) throw error; });
    },
    openPr: async (issue, base, title, report = "", branch = branchOf(issue)) => {
      const text = inert(report.trim());
      const body = descriptionOf(issue, report, ticketsAt);
      let edited = false;
      await create(branch, base, `#${issue} — ${title}`, body).catch(async (error: Error) => {
        if (!/already exists/i.test(error.message)) throw error;
        if (text === "") return;
        const existing = await open(branch);
        if (existing === undefined) throw error;
        await gl.call({ method: "PUT", path: mrPath(existing.iid), body: { description: body } });
        edited = true;
      });
      if (!edited) return "";
      const now = await open(branch).then((mr) => mr?.description ?? null, () => null);
      return now?.includes(text) === true ? "" : "the description of the merge request does not contain the report after the edit";
    },
    openEpicPr: async (epic, base, title, body) => (await create(`epic/${epic}`, base, `#${epic} — ${title}`, inert(epicBody(epic, body, ticketsAt)))).web_url ?? "",
    link: async (mr) => (await get(mr)).web_url ?? "",
    issueLink: (issue) => (ticketsAt === undefined ? links.issue(issue) : `${ticketsAt.replace(/\/*$/, "/")}${issue}`), commitLink: links.commit, branchLink: links.branch, imageLink: links.image,
    prBody: async (mr) => (await get(mr)).description ?? "",
    setPrBody: async (mr, body) => { await gl.call({ method: "PUT", path: mrPath(mr), body: { description: body } }); },
    // `sha`: GitLab refuses (409) a merge request whose source branch is no longer at it; the refusal throws, as `gh pr merge --match-head-commit` does.
    merge: async (mr, head) => {
      const done = (await gl.call({ method: "PUT", path: mrPath(mr, "/merge"), body: { sha: head, should_remove_source_branch: true } })) as Mr;
      if (done.state !== "merged") throw new Error(`merge request !${mr} was not merged (${done.state})`);
      return "";
    },
    isMerged: async (mr) => (await get(mr)).state === "merged",
    closePr: async (mr, reason) => {
      const { source_branch } = await get(mr);
      await gl.call({ method: "POST", path: mrPath(mr, "/notes"), body: { body: reason } });
      await gl.call({ method: "PUT", path: mrPath(mr), body: { state_event: "close" } });
      await gl.call({ method: "DELETE", path: gl.project(repo, `/repository/branches/${encodeURIComponent(source_branch)}`) }).catch((error: Error) => { if (!/\b404\b/.test(error.message)) throw error; });
      return "";
    },
    // Closing and reopening does not start a GitLab merge request's checks again: a new pipeline for it does.
    restartPr: async (mr) => { await gl.call({ method: "POST", path: mrPath(mr, "/pipelines") }); },
    // A rebase brings the source branch up to date with the target, a new head.
    updatePr: async (mr) => { await gl.call({ method: "PUT", path: mrPath(mr, "/rebase") }); },
    prSize: async (mr) => {
      const diffs = (await gl.pages({ path: mrPath(mr, "/diffs") })) as Array<{ diff: string }>;
      const lines = diffs.flatMap((one) => one.diff.split("\n"));
      return { additions: lines.filter((one) => one.startsWith("+")).length, deletions: lines.filter((one) => one.startsWith("-")).length };
    },
    mergedPrs: async (base) => {
      const asked = (state: string) => gl.call({ path: gl.project(repo, "/merge_requests"), query: { state, target_branch: base, scope: "all", order_by: "updated_at", sort: "desc", per_page: 100 } }) as Promise<Mr[]>;
      return [...(await asked("merged")), ...(await asked("closed"))].map((mr) => ({ number: mr.iid, opened: mr.created_at, merged: mr.merged_at, branch: mr.source_branch }));
    },
    headOf: async (base) => ((await gl.call({ path: gl.project(repo, "/repository/commits"), query: { ref_name: base, per_page: 1 } })) as Array<{ id?: string }>)[0]?.id,
    ...gitlabCi(gl, repo),
    baseFacts: (base, mask) => baseFacts(gl, repo, base, mask),
    pullsText: (branches) => pullsText(gl, repo, branches),
    previousReport: (issue, mr, mask, log) => previousReport({ gl, repo, mask, log }, issue, mr),
    result: (branch, sha) => resultOf(gl, repo, branch, sha), hasRun: (branch, sha) => hasRun(gl, repo, branch, sha), whatFailed: (failures, mask) => whatFailed(gl, repo, failures, mask),
  };
}
