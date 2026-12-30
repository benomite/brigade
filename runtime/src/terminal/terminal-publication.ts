import { accountsOf, pairedWithApp } from "../account/index.ts";
import type { Gh } from "../code-host/index.ts";
import { serveTerminal } from "./station-terminal.ts";

export function terminalPublication(root: string, gh: Gh, served: () => string[]): () => Record<string, unknown> {
  const accounts = accountsOf(gh);
  const terminal = serveTerminal({ root, env: process.env, served, stationAccount: accounts.station, accountOfToken: accounts.ofToken, say: console.error });
  return () => {
    if (pairedWithApp(root)) void terminal.start();
    return terminal.documents();
  };
}
