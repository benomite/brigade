import { TRUSTED } from "../../shared/index.ts";
import { type Gh } from "./gh.ts";

type Pull = { number: number; title: string; state: string; draft: boolean; head: { ref: string }; base: { ref: string }; merged_at: string | null; updated_at?: string; author_association: string };

const line = (pull: Pull): string =>
  `#${pull.number} ${pull.head.ref} → ${pull.base.ref} : ${pull.merged_at ? `merged at ${pull.merged_at}` : `${pull.draft ? "open (draft)" : pull.state}${pull.state === "open" && pull.updated_at ? `, updated at ${pull.updated_at}` : ""}`} — ${pull.title}`;

export async function pullsText(gh: Gh, repo: string, branches: string[] | null): Promise<string> {
  const listed = await gh(["api", `repos/${repo}/pulls?state=${branches === null ? "open" : "all"}&per_page=100`]).then(
    (raw) => (JSON.parse(raw) as Pull[]).filter((pull) => TRUSTED.has(pull.author_association) && (branches === null || branches.includes(pull.head.ref) || branches.includes(pull.base.ref))),
    (error: Error) => `could not be read: ${error.message.slice(0, 200)}`,
  );
  return typeof listed === "string" ? listed : listed.map(line).join("\n") || "aucune";
}
