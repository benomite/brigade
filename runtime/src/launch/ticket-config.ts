const WHOLE = new Set(["filter", "diff", "merge", "mergetool", "difftool", "credential", "includeif", "pager", "man", "browser", "guitool", "trailer", "submodule", "url"]);
const BY_SECTION: Record<string, string[]> = { remote: ["uploadpack", "receivepack", "vcs"], gpg: ["program", "defaultkeycommand"] };
const PLAIN = new Set([
  "core.fsmonitor", "core.hookspath", "core.pager", "core.editor", "core.sshcommand", "core.askpass", "core.gitproxy", "core.alternaterefscommand",
  "diff.external", "diff.tool", "merge.tool", "sequence.editor", "credential.helper", "gpg.program", "uploadpack.packobjectshook",
  "sendemail.smtpserver", "web.browser", "init.templatedir",
]);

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
