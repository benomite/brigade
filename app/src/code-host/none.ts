// A code host with no deliveries: for a project whose code is not read by the app yet (its tickets are on GitLab, and the board has no merge request to show).
import type { CodeHost } from "./host.ts";

const refused = () => Promise.resolve({ status: 404, data: { message: "no code host" } });
export const noCodeHost = (): CodeHost => ({
  pull: () => Promise.resolve(null), openPulls: () => Promise.resolve([]), closedPulls: () => Promise.resolve([]), closedOnEpic: () => Promise.resolve([]),
  checks: () => Promise.resolve([null, null]), branchHead: () => Promise.resolve(null),
  file: refused, pullFiles: refused, findPulls: () => Promise.resolve([]), setPullState: refused, repository: refused,
  createBranch: refused, writeFile: refused, openPull: refused, deleteBranch: refused,
});
