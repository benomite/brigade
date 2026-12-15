// The first start after the update (migration step 2): the list the shared gist would start from, prepared from this computer's
// projects, its own station's file and the old station gists the phone reads, all read only. Each repository becomes GitHub's
// numeric ID with this device's own access; one that cannot be read is listed, never dropped. Nothing is written until the
// user confirms, and then only the new gist: the old gists and the station's file are not touched.
import type { AnswerGitHub, CallGitHub } from "../account/board/client.ts";
import type { sharedList } from "./gist.ts";

export type Source = "computer" | "station" | "phone";
export type Ready = { id: string; repository: string; sources: Source[] };
export type Unreadable = { repository: string; reason: string; sources: Source[] };
// `notes`: a source that could not be read at all, said on the screen instead of leaving its projects out silently.
export type Plan = { ready: Ready[]; unreadable: Unreadable[]; notes: string[] };

const NAME = /^(?!\.+\/)(?!.*\/\.+$)[\w.-]+\/[\w.-]+$/;

// GitHub's answer for one repository: its numeric ID, or why there is none.
export async function identify(call: CallGitHub, repository: string): Promise<{ id: string } | { reason: string }> {
  if (!NAME.test(repository)) return { reason: "this is not a GitHub repository name, <owner>/<name>" };
  let answer: AnswerGitHub;
  try {
    answer = await call(`/repos/${repository}`);
  } catch (error) {
    return { reason: `GitHub could not be reached: ${(error as Error).message.split("\n")[0]}` };
  }
  const id = (answer.data as { id?: unknown } | null)?.id;
  if (answer.status === 200 && typeof id === "number" && Number.isSafeInteger(id) && id > 0) return { id: String(id) };
  return { reason: answer.status === 404 ? "404: GitHub does not find it, or this account cannot read it" : `GitHub answered ${answer.status}` };
}

export async function prepare(sources: Record<Source, () => Promise<string[]> | string[]>, call: CallGitHub): Promise<Plan> {
  const asked = new Map<string, Set<Source>>();
  const notes: string[] = [];
  for (const [source, read] of Object.entries(sources) as Array<[Source, () => Promise<string[]> | string[]]>) {
    try {
      for (const repository of await read()) {
        const key = repository.trim().toLowerCase();
        if (key !== "") (asked.get(key) ?? asked.set(key, new Set()).get(key)!).add(source);
      }
    } catch (error) {
      notes.push(`The ${source} source could not be read: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  const byId = new Map<string, Ready>();
  const unreadable: Unreadable[] = [];
  for (const [repository, from] of asked) {
    const found = await identify(call, repository);
    // A repository renamed or written twice with another case has one ID: one project.
    if ("reason" in found) unreadable.push({ repository, reason: found.reason, sources: [...from] });
    else {
      const one = byId.get(found.id) ?? { id: found.id, repository, sources: [] };
      one.sources = [...new Set([...one.sources, ...from])];
      byId.set(found.id, one);
    }
  }
  return { ready: [...byId.values()], unreadable, notes };
}

// What the screen asks: the plan (none when the account already has a gist, or there is nothing to migrate), the
// confirmation that creates the gist, and the cancellation that writes nothing.
export function holdTheMigration(options: { list: Pick<ReturnType<typeof sharedList>, "find" | "writeProjects">; sources: Parameters<typeof prepare>[0]; call: CallGitHub }) {
  let plan: Promise<Plan | null> | undefined;
  const see = (): Promise<Plan | null> =>
    (plan ??= (async () => {
      if ((await options.list.find()) !== null) return null;
      const prepared = await prepare(options.sources, options.call);
      return prepared.ready.length + prepared.unreadable.length === 0 ? null : prepared;
    })().catch(() => null));
  return {
    see,
    async confirm(): Promise<void> {
      const seen = await see();
      // The plan is kept until the write succeeds: after a failure, a second confirmation writes again.
      if (seen !== null && seen.ready.length > 0) await options.list.writeProjects(seen.ready.map(({ id }) => id));
      plan = Promise.resolve(null);
    },
    cancel(): void {
      plan = Promise.resolve(null);
    },
  };
}
