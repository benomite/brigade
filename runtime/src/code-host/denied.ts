import { DENIED_COMMANDS } from "../engine/engine.ts";
import type { Providers } from "../shared/providers.ts";
import { DENIED_GITHUB } from "./github/denied.ts";
import { DENIED_GITLAB } from "./gitlab/denied.ts";

const BY_HOST: Record<Providers["codeHost"], readonly string[]> = { github: DENIED_GITHUB, gitlab: DENIED_GITLAB };

// What an agent may never run on a project's code host: the host's own merge commands, and what is denied on every host.
export const deniedOn = (host: Providers["codeHost"]): readonly string[] => [...BY_HOST[host], ...DENIED_COMMANDS];
