import { hostname, networkInterfaces } from "node:os";

export type TerminalDocument = { port: number; addresses: string[]; fingerprint: string };

export const TERMINAL_FILE = "terminal.json";
export const DEFAULT_PORT = 7443;
const LINK_LOCAL_IPV6 = /^fe80:/i;

export function portOf(env: NodeJS.ProcessEnv): number {
  const port = Number(env.BRIGADE_TERMINAL_PORT || DEFAULT_PORT);
  return Number.isInteger(port) && port >= 0 && port < 65536 ? port : DEFAULT_PORT;
}

const FIRST_PASSED_FD = 3;

export function inheritedFdOf(env: NodeJS.ProcessEnv, pid: number = process.pid): number | undefined {
  return Number(env.LISTEN_PID) === pid && Number(env.LISTEN_FDS) >= 1 ? FIRST_PASSED_FD : undefined;
}

export function addressesOf(env: NodeJS.ProcessEnv, interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces(), host: string = hostname()): string[] {
  const own = Object.values(interfaces).flatMap((list) => list ?? []).filter((one) => !one.internal && !LINK_LOCAL_IPV6.test(one.address)).map((one) => one.address);
  const declared = (env.BRIGADE_TERMINAL_ADDRESSES ?? "").split(",").map((one) => one.trim()).filter(Boolean);
  return [...new Set([...own, host, ...declared])];
}

export const terminalDocument = (port: number, addresses: string[], fingerprint: string): TerminalDocument => ({ port, addresses, fingerprint });
