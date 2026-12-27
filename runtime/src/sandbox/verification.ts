const READS = ["ls", "pwd", "cat", "head", "tail", "wc"];
const MKDIR = /^mkdir( -p)?( [^-\s]\S*)+ $/;
const RELOCATION = /^((git )?mv|cp)( [^-\s]\S*){2,} $/;
const FORBIDDEN = /[&|$`()<>{}\\"'\n\r\t]/;
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(\S*)$/;
const DANGEROUS_VARIABLE = /^(PATH|HOME|SHELL|IFS|ENV|BASH_ENV|(DY)?LD_\w*)=/i;
const OUTSIDE_WORKTREE = /(^|[=,@]|^--?[\w-]+:|^-[A-Za-z0-9]+)[\/~]/;

const words = (text: string) => text.split(/\s+/).filter(Boolean);
const outsideWorktree = (m: string[]) => m.some((x) => x.split("/").includes("..") || OUTSIDE_WORKTREE.test(x));

export function isACheck(command: string, declared: string[] = []) {
  const all = words(command.replace(/;/g, " "));
  if (FORBIDDEN.test(command) || outsideWorktree(all) || all.some((x) => DANGEROUS_VARIABLE.test(x))) return false;
  const links = command.split(";").filter((x) => x.trim() !== "");
  return links.length > 0 && links.every((maillon) => {
    const m = words(maillon), remains = `${m.slice(m.findIndex((x) => !ASSIGNMENT.test(x))).join(" ")} `;
    return READS.includes(m[0] ?? "") || MKDIR.test(remains) || RELOCATION.test(remains) || declared.some((d) => remains.startsWith(`${words(d).join(" ")} `));
  });
}

export const aimsAtACheck = (c: string, d: string[]) =>
  /(^|;)\s*[A-Za-z_]\w*=/.test(c) || words(c.replace(/[;&|]/g, " ")).some((x) => ["mkdir", "mv", "cp"].includes(x) || d.some((e) => words(e)[0] === x));
