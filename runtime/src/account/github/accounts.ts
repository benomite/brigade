import type { Gh } from "../../code-host/index.ts";
import { readLocal } from "./publication.ts";

const USER_URL = "https://api.github.com/user";

export const pairedWithApp = (root: string): boolean => readLocal(root).appairee;

export const accountsOf = (gh: Gh, fetcher: typeof fetch = fetch) => ({
  station: async (): Promise<number> => (JSON.parse(await gh(["api", "/user"])) as { id: number }).id,
  ofToken: async (token: string): Promise<number | null> => {
    const answer = await fetcher(USER_URL, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "brigade-station" } });
    if (!answer.ok) return null;
    const { id } = (await answer.json()) as { id?: unknown };
    return typeof id === "number" ? id : null;
  },
});
