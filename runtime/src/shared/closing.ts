// A closing issue: the closer's mark in its body, or its title (`Closing pass on …`). The app's Agents tab and the kitchen's merge share this rule.
export const isClosing = (issue: { title?: string | null; body?: string | null }) => /<!--\s*brigade:fermeture\b/.test(issue.body ?? "") || /^Closing pass\b/.test(issue.title ?? "");
