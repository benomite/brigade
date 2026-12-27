export const TICKET_STORES = ["github", "gitlab"] as const;
export const CODE_HOSTS = ["github", "gitlab"] as const;
export type Providers = { ticketStore: (typeof TICKET_STORES)[number]; codeHost: (typeof CODE_HOSTS)[number] };
export const GITHUB: Providers = { ticketStore: "github", codeHost: "github" };

const KEYS = [{ key: "ticketStore", served: TICKET_STORES }, { key: "codeHost", served: CODE_HOSTS }] as const;

export function readProviders(file: Record<string, unknown>): Providers | { unreadable: string } {
  const providers: Record<string, string> = { ...GITHUB };
  for (const { key, served } of KEYS) {
    const value = file[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !(served as readonly string[]).includes(value)) return { unreadable: `.brigade/kitchen.json: "${key}" is ${JSON.stringify(value)}: Brigade serves ${served.map((name) => `"${name}"`).join(", ")}` };
    providers[key] = value;
  }
  return providers as Providers;
}
