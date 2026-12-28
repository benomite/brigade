import { githubHost } from "../../code-host/github.ts";
import type { CallGitHub } from "../../account/board/client.ts";
export const FILE_OF_PROJECT = ".claude/brigade/projet.json";
const DURATION_OF_ACCOUNT_MS = 5 * 60_000;
export type Look = { login: string | null; chef: string | null };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export type WaitOfOthers<T> = { attente: T; qui: string[] };
export type Share<T> = { siennes: T[]; autres: WaitOfOthers<T>[] };

export function shareTheCards<T extends { assignes?: readonly string[] }>(waits: readonly T[], { login, chef }: Look): Share<T> {
  if (login === null || chef === null) return { siennes: [...waits], autres: [] };
  const share: Share<T> = { siennes: [], autres: [] };
  for (const wait of waits) {
    const who = wait.assignes === undefined || wait.assignes.length === 0 ? [chef] : [...wait.assignes];
    if (who.some((expected) => same(expected, login))) share.siennes.push(wait);
    else share.autres.push({ attente: wait, qui: who });
  }
  return share;
}

async function ownerHuman(call: CallGitHub, repository: string, organisation: string | null): Promise<string | null> {
  const readOne = await call(`/repos/${repository}`);
  if (readOne.status !== 200) return null;
  const owner = (readOne.data as { owner?: { login?: unknown; type?: unknown } } | null)?.owner;
  if (owner?.type === "Organization") return organisation;
  return typeof owner?.login === "string" && owner.login !== "" ? owner.login : repository.split("/")[0] || null;
}

export async function readTheChef(call: CallGitHub, repository: string, byDefault: string | null = null): Promise<string | null> {
  try {
    const owner = () => ownerHuman(call, repository, byDefault);
    const readOne = await githubHost(repository, call).file(FILE_OF_PROJECT);
    if (readOne.status === 404) return await owner();
    if (readOne.status !== 200) return null;
    const content = (readOne.data as { content?: unknown } | null)?.content;
    if (typeof content !== "string") return null;
    const settings: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(content), (sign) => sign.charCodeAt(0))));
    const chef = typeof settings === "object" && settings !== null ? (settings as { chef?: unknown }).chef : undefined;
    return typeof chef === "string" && chef.trim() !== "" ? chef.trim() : await owner();
  } catch {
    return null;
  }
}

export function holdTheLogin(read: () => Promise<{ login: string } | object>, options: { dureeMs?: number; maintenant?: () => number } = {}) {
  const duration = options.dureeMs ?? DURATION_OF_ACCOUNT_MS;
  const now = options.maintenant ?? Date.now;
  let held: { login: Promise<string | null>; le: number } | undefined;
  return {
    login(): Promise<string | null> {
      if (held !== undefined && now() - held.le < duration) return held.login;
      const login = read().then(
        (readOne) => ("login" in readOne && typeof readOne.login === "string" ? readOne.login : null),
        () => null,
      );
      const that = { login, le: now() };
      held = that;
      void login.then((readOne) => {
        if (readOne === null && held === that) held = undefined;
      });
      return login;
    },
    oublier() {
      held = undefined;
    },
  };
}

export function shareOfCardsAssigned({ appeler: call, depot: repository, login }: { appeler: CallGitHub; depot: string; login: () => Promise<string | null> }) {
  return async <T extends { assignes?: readonly string[] }>(waits: readonly T[]): Promise<Share<T>> => {
    const who = await login();
    if (who === null) return { siennes: [...waits], autres: [] };
    return shareTheCards(waits, { login: who, chef: await readTheChef(call, repository, who) });
  };
}
