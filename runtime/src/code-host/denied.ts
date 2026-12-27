import { DENIED_GITHUB } from "./github/denied.ts";
import { DENIED_GITLAB } from "./gitlab/denied.ts";

export const deniedOn = (host?: string): readonly string[] => (host === "gitlab" ? DENIED_GITLAB : DENIED_GITHUB);
