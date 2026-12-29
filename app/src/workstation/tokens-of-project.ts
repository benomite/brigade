import { execFile } from "node:child_process";
import { join } from "node:path";
import type { Locale } from "../box.ts";
import { PRINCIPAL } from "./role.ts";
import type { ReadTokensOfProject } from "../board/tokens-by-role.ts";

export const readTokensOfProjectOn = (locale: Locale, project: string): ReadTokensOfProject => () =>
  new Promise((resolve) =>
    execFile(locale.node, [join(locale.runtime, PRINCIPAL), "tokens", project, "--by-ticket"], { env: { ...locale.env, BRIGADE_STATION_DIR: locale.racine } }, (error, stdout) => resolve(error === null ? stdout : undefined)),
  );
