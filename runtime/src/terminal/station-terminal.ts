import { join } from "node:path";
import { certificateOf } from "./certificate.ts";
import { addressesOf, inheritedFdOf, portOf, terminalDocument, TERMINAL_FILE } from "./publication.ts";
import { nodePty } from "./pty.ts";
import { terminalServer } from "./server.ts";

const SECOND_COMMAND = join(import.meta.dirname, "..", "..", "commands", "second.ts");

export type StationTerminalOptions = {
  root: string;
  env: NodeJS.ProcessEnv;
  served: () => string[];
  stationAccount: () => Promise<number>;
  accountOfToken: (token: string) => Promise<number | null>;
  say: (line: string) => void;
};

export function serveTerminal(options: StationTerminalOptions) {
  let listening: { port: number; fingerprint: string } | undefined;
  let tried = false;
  return {
    start: async (): Promise<void> => {
      if (tried) return;
      tried = true;
      try {
        const certificate = certificateOf(options.root);
        const server = terminalServer({
          certificate,
          port: portOf(options.env),
          inheritedFd: inheritedFdOf(options.env),
          served: options.served,
          stationAccount: options.stationAccount,
          accountOfToken: options.accountOfToken,
          commandOf: (project) => ({ command: process.execPath, args: [SECOND_COMMAND, project], env: { ...options.env, BRIGADE_STATION_DIR: options.root } }),
          openPty: nodePty,
          say: options.say,
        });
        listening = { port: await server.listen(), fingerprint: certificate.fingerprint };
      } catch (error) {
        options.say(`terminal: the station's second is not served — ${(error as Error).message}`);
      }
    },
    documents: (): Record<string, unknown> => (listening === undefined ? {} : { [TERMINAL_FILE]: terminalDocument(listening.port, addressesOf(options.env), listening.fingerprint) }),
  };
}
