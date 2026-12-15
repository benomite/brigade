// The repositories the desktop turns IDs into, and names into IDs, with this device's own `gh`: a name never comes from the gist.
import { execFile } from "node:child_process";

export type Repositories = {
  // `null`: GitHub answers 404 (no such repository, or this account cannot read it). Any other failure throws.
  nameOf(id: string): Promise<string | null>;
  idOf(repository: string): Promise<string | null>;
};

export function repositoriesOfGh(settings: { gh: string; delayMs: number }): Repositories {
  const get = (path: string, query: string): Promise<string | null> =>
    new Promise((resolve, reject) => {
      execFile(settings.gh, ["api", path, "--jq", query], { windowsHide: true, timeout: settings.delayMs, env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } }, (error, output, errors) => {
        if (error === null) return resolve(output.trim());
        if (/HTTP 404/.test(errors)) return resolve(null);
        reject(new Error(errors.trim().split("\n").at(-1) || error.message));
      });
    });
  return {
    nameOf: (id) => get(`/repositories/${encodeURIComponent(id)}`, ".full_name"),
    idOf: async (repository) => {
      const id = await get(`/repos/${repository}`, ".id");
      return id !== null && /^[1-9]\d{0,15}$/.test(id) ? id : null;
    },
  };
}
