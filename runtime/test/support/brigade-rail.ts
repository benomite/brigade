// A fake `gh` for Brigade's own rail, where the pass files the repair of its proof folder (#6247): it opens tickets from #100 on,
// lists them by label (closed ones too with `--state all`), reopens, labels and comments them, and says whether a project is private.
import type { Gh } from "../../src/code-host/github/gh.ts";

export type RailTicket = { number: number; title: string; body: string; labels: string[]; closed: boolean; closedAt: string | null; comments: string[] };

export function brigadeRailGh(options: { private?: boolean } = {}) {
  const tickets: RailTicket[] = [];
  const gh: Gh = async (args, input) => {
    const flag = (name: string) => args[args.indexOf(name) + 1] ?? "";
    if (args[0] === "api" && args.includes(".private")) return String(options.private === true);
    if (args[0] === "label") return "";
    if (args[0] === "issue" && args[1] === "list") return JSON.stringify(tickets.filter((one) => one.labels.includes(flag("--label")) && (!one.closed || flag("--state") === "all")).map((one) => ({ number: one.number, title: one.title, state: one.closed ? "CLOSED" : "OPEN", closedAt: one.closedAt })));
    if (args[0] === "issue" && args[1] === "create") {
      tickets.push({ number: 100 + tickets.length, title: flag("--title"), body: input ?? "", labels: flag("--label").split(",").filter(Boolean), closed: false, closedAt: null, comments: [] });
      return `https://github.com/benomite/brigade/issues/${99 + tickets.length}\n`;
    }
    const one = tickets.find((ticket) => ticket.number === Number(args[2]));
    if (one === undefined) throw new Error(`brigade rail gh: ${args.join(" ")}`);
    if (args[1] === "reopen") return Object.assign(one, { closed: false, closedAt: null }), "";
    if (args[1] === "comment") return one.comments.push(input ?? ""), "";
    if (args[1] === "edit") {
      one.labels = [...new Set([...one.labels, ...flag("--add-label").split(",").filter(Boolean)])];
      if (args.includes("--remove-label")) one.labels = one.labels.filter((label) => !flag("--remove-label").split(",").includes(label));
      return "";
    }
    throw new Error(`brigade rail gh: ${args.join(" ")}`);
  };
  // The ticket's fix merged at `at`: GitHub closes it, the kitchen labels it no more.
  const close = (number: number, at: string) => Object.assign(tickets.find((one) => one.number === number) as RailTicket, { closed: true, closedAt: at, labels: ["prio:0", "kitchen-defect"] });
  return { gh, tickets, close };
}
