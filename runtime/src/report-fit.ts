// Whether a cook's report fits its ticket (#5005): length alone does not make a report. A ticket lists numbered
// acceptance criteria; a report is complete when it answers each of them, by its number ("Criterion 2", "2.", "2)").
// A ticket without such a list keeps the old rule: any report of MIN_REPORT characters or more fits.
export const MIN_REPORT = 40; // under this many characters, a cook's last message is not a report

// How many numbered criteria the ticket asks for: the list under its "Acceptance criteria" heading.
export function criteriaOf(ticket: string): number {
  const section = /^#+\s*Acceptance criteria\s*$([\s\S]*?)(?=^#+\s|(?![\s\S]))/im.exec(ticket)?.[1] ?? "";
  return new Set([...section.matchAll(/^\s*(\d+)\.\s/gm)].map((one) => one[1])).size;
}

export function fits(report: string, criteria: number): boolean {
  if (report.trim().length < MIN_REPORT) return false;
  for (let k = 1; k <= criteria; k++) if (!new RegExp(`criteri\\w*\\s*#?${k}\\b|^[\\s>*#-]*\\**${k}[.):]`, "im").test(report)) return false;
  return true;
}

// The report a delivery carries on: the new one, unless it does not fit the ticket and the earlier one does.
export const carried = (earlier: string, next: string, criteria: number) => (!fits(next, criteria) && criteria > 0 && fits(earlier, criteria) ? earlier : next);
