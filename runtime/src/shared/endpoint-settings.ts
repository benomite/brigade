import { ENDPOINT_SHOWN } from "./engines-shown.ts";
import { readJson, readText } from "./read-json.ts";

export type Endpoint = { baseUrl: string; host: string; model: string; keyFile: string | null; key: string | null };
type EndpointReading = { endpoint: Endpoint } | { missing: string[] };

type Declared = { engine?: unknown; fallbackEngine?: unknown; endpoint?: { baseUrl?: unknown; model?: unknown; keyFile?: unknown } };

export const trimmedText = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
export const hostOfBaseUrl = (baseUrl: string): string | null => (URL.canParse(baseUrl) && /^https?:$/.test(new URL(baseUrl).protocol) ? new URL(baseUrl).host : null);

const declaredEndpoint = (settingsFile: string | undefined) => (settingsFile ? readJson<Declared | null>(settingsFile, null)?.endpoint : undefined);

export const endpointKeyFile = (settingsFile: string | undefined): string | null => trimmedText(declaredEndpoint(settingsFile)?.keyFile);

export function readEndpoint(settingsFile: string | undefined): EndpointReading {
  if (!settingsFile) return { missing: ["BRIGADE_STATION_SETTINGS names no settings file, so the endpoint is not declared"] };
  const declared = declaredEndpoint(settingsFile);
  const baseUrl = trimmedText(declared?.baseUrl), model = trimmedText(declared?.model), keyFile = trimmedText(declared?.keyFile);
  const missing: string[] = [];
  const host = baseUrl === null ? null : hostOfBaseUrl(baseUrl);
  if (baseUrl === null) missing.push(`no endpoint.baseUrl in ${settingsFile}: the base URL of the model's API`);
  else if (host === null) missing.push(`endpoint.baseUrl “${baseUrl}” in ${settingsFile} is not an http(s) URL`);
  if (model === null) missing.push(`no endpoint.model in ${settingsFile}: the name of the model`);
  const key = keyFile === null ? null : trimmedText(readText(keyFile, null));
  if (keyFile !== null && key === null) missing.push(`endpoint.keyFile “${keyFile}” is unreadable or empty: it must name a file that holds the API key`);
  return missing.length > 0 || baseUrl === null || model === null || host === null ? { missing } : { endpoint: { baseUrl, host, model, keyFile, key } };
}

export function endpointHosts(settingsFile: string | undefined): string[] {
  const declared = settingsFile ? readJson<Declared | null>(settingsFile, null) : null;
  if (declared?.engine !== ENDPOINT_SHOWN.id && declared?.fallbackEngine !== ENDPOINT_SHOWN.id) return [];
  const reading = readEndpoint(settingsFile);
  return "endpoint" in reading ? [reading.endpoint.host] : [];
}
