// A change that removes a running kitchen agent must name it in its PR description (the closer vanished in #4499 unsaid).
// The one list of the kitchen's agents is `agents/kitchen-agents.json`; an agent exists at a ref when it is listed there and its prompt file is there.
import type { Git } from "./worktree-git.ts";
export const AGENTS_LIST = "agents/kitchen-agents.json";
type Listed = { agents: Array<{ name: string; prompt: string }> };
const show = (git: Git, cwd: string, ref: string, path: string) => git(cwd, ["show", `${ref}:${path}`]).catch(() => null);
export async function agentsAt(git: Git, cwd: string, ref: string): Promise<string[]> {
  const text = await show(git, cwd, ref, AGENTS_LIST);
  if (text === null) return [];
  const found: string[] = [];
  for (const agent of (JSON.parse(text) as Listed).agents) if ((await show(git, cwd, ref, agent.prompt)) !== null) found.push(agent.name);
  return found;
}
const names = (description: string, name: string) => new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`, "i").test(description);
// The agents on `base` that are gone at `head` and that the description does not name.
export async function unnamedRemovedAgents(git: Git, cwd: string, base: string, head: string, description: () => Promise<string>): Promise<string[]> {
  const after = new Set(await agentsAt(git, cwd, head));
  const gone = (await agentsAt(git, cwd, base)).filter((name) => !after.has(name));
  if (gone.length === 0) return gone; // the description is read (one GitHub call) only when an agent is gone
  const text = await description();
  return gone.filter((name) => !names(text, name));
}
