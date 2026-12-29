import { execFile } from "node:child_process";
import { join } from "node:path";
import type { Locale } from "../box.ts";
import { PRINCIPAL } from "./role.ts";
import type { ReadTokensOfTicket } from "../board/tokens-by-role.ts";

export const readTokensOfTicketOn = (locale: Locale, project: string): ReadTokensOfTicket => (ticket) =>
  new Promise((resolve) =>
    execFile(locale.node, [join(locale.runtime, PRINCIPAL), "tokens", project, String(ticket)], { env: { ...locale.env, BRIGADE_STATION_DIR: locale.racine } }, (error, stdout) => resolve(error === null ? stdout : undefined)),
  );
