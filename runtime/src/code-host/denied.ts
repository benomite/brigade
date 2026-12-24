import { DENIED_GITHUB } from "./github/denied.ts";
import { DENIED_GITLAB } from "./gitlab/denied.ts";

// What an agent may never run on a project's code host: the host's own merge commands (`git push` is denied on every host, by the engine).
export const deniedOn = (host?: string): readonly string[] => (host === "gitlab" ? DENIED_GITLAB : DENIED_GITHUB);
