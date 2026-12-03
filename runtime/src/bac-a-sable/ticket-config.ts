// The settings of a ticket repository that make git run a program (#5245). The folder's configuration is the agent's to write:
// before a step, the kitchen takes these out of it, whatever name the agent gave a driver, a filter or a remote.

// A section with a subsection (`filter.<name>.clean`): every key of these sections runs, or points to, a program or a file.
const WHOLE = new Set(["filter", "diff", "merge", "mergetool", "difftool", "credential", "includeif", "pager", "man", "browser", "guitool", "trailer", "submodule", "url"]);
// The keys of the other sections that do (`remote.<name>.uploadpack`, `gpg.<format>.program`).
const BY_SECTION: Record<string, string[]> = { remote: ["uploadpack", "receivepack", "vcs"], gpg: ["program", "defaultkeycommand"] };
// Without a subsection.
const PLAIN = new Set([
  "core.fsmonitor", "core.hookspath", "core.pager", "core.editor", "core.sshcommand", "core.askpass", "core.gitproxy", "core.alternaterefscommand",
  "diff.external", "diff.tool", "merge.tool", "sequence.editor", "credential.helper", "gpg.program", "uploadpack.packobjectshook",
  "sendemail.smtpserver", "web.browser", "init.templatedir",
]);

// The names `git config --list --name-only` gave (section and variable in lower case, the subsection as written) that run a program.
export function programSettings(names: readonly string[]): string[] {
  return names.filter((name) => {
    const first = name.indexOf("."), last = name.lastIndexOf(".");
    if (first < 0) return false;
    const section = name.slice(0, first).toLowerCase(), variable = name.slice(last + 1).toLowerCase();
    if (section === "include") return true;
    if (first === last) return PLAIN.has(`${section}.${variable}`);
    return WHOLE.has(section) || (BY_SECTION[section]?.includes(variable) ?? false);
  });
}
