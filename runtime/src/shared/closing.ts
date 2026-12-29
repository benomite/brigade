export const isClosing = (issue: { title?: string | null; body?: string | null }) => /<!--\s*brigade:fermeture\b/.test(issue.body ?? "") || /^Closing pass\b/.test(issue.title ?? "");
export { TOKEN_ROLES } from "./tokens-by-role.ts";
