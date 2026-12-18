// What the ticket store needs of the code host to build the queue: the open deliveries and the epic branches, read on the host the project declares.
import type { Gh } from "../kitchen/github.ts";
import type { Gl } from "../kitchen/gitlab.ts";
import type { PullRequest } from "../kitchen/decide.ts";
import { readHost } from "../ticket-store/github/github.ts";
import { openDeliveries } from "./gitlab/gitlab.ts";

export type HostReader = () => Promise<{ prs: PullRequest[]; epicBranches: number[] }>;
export const hostReader = (codeHost: "github" | "gitlab", { gh, gl }: { gh: Gh; gl: Gl }, repo: string): HostReader =>
  codeHost === "github"
    ? () => readHost(gh, repo)
    : async () => ({ prs: await openDeliveries(gl, repo), epicBranches: ((await gl.pages({ path: gl.project(repo, "/repository/branches"), query: { search: "^epic/" } })) as Array<{ name: string }>).map((one) => Number(one.name.replace(/^epic\//, ""))).filter(Number.isInteger) });
