export const SEATBELT = "/usr/bin/sandbox-exec";

export const MINIMUM_VERSION = "2.1.246";

export const VERSION = /(\d+)\.(\d+)\.(\d+)/;

export function atLeast(version: string, minimum: string): boolean {
  const [a, b] = [version, minimum].map((text) => (VERSION.exec(text) ?? []).slice(1).map(Number));
  if (a?.length !== 3 || b?.length !== 3) return false;
  for (let rank = 0; rank < 3; rank++) if (a[rank] !== b[rank]) return (a[rank] ?? 0) > (b[rank] ?? 0);
  return true;
}
