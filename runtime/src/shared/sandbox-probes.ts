import { existsSync } from "node:fs";
export const SEATBELT = "/usr/bin/sandbox-exec";

export const enclosureBinary = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => (platform === "darwin" ? SEATBELT : env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap");

export const hasEnclosure = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => existsSync(enclosureBinary(platform, env));

export const seatbeltBaseRules = (net: boolean): string[] => [
  "(version 1)", "(allow default)", "(deny network*)", ...(net ? ['(allow network* (remote ip "localhost:*"))'] : []),
  "(deny lsopen)", "(deny mach-lookup)", "(deny mach-register)",
  '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))',
  "(deny file-write*)", '(allow file-write* (literal "/dev/null"))',
];

export const MINIMUM_VERSION = "2.1.246";

export const VERSION = /(\d+)\.(\d+)\.(\d+)/;

export function atLeast(version: string, minimum: string): boolean {
  const [a, b] = [version, minimum].map((text) => (VERSION.exec(text) ?? []).slice(1).map(Number));
  if (a?.length !== 3 || b?.length !== 3) return false;
  for (let rank = 0; rank < 3; rank++) if (a[rank] !== b[rank]) return (a[rank] ?? 0) > (b[rank] ?? 0);
  return true;
}
