import { holdToken } from "../../relay/index.ts";
import { codexSafeguards, ENDPOINT_SHOWN, type CodexStation } from "../../shared/index.ts";
import { endpointKeyFile, readEndpoint, type Endpoint } from "../../shared/index.ts";
import { DENIED_COMMANDS, type Engine, type StartRequest } from "../engine.ts";
import { codex } from "../codex/codex.ts";
import { argumentsCodex, codexEnvironment } from "../codex/launch.ts";
import { privateHome } from "../codex/credential.ts";

const KEY_VARIABLE = "BRIGADE_ENDPOINT_API_KEY";
const PROVIDER = "brigade-endpoint";

const providerArguments = (endpoint: Endpoint): string[] => {
  const settings = { name: "Model endpoint", base_url: endpoint.baseUrl, wire_api: "responses", ...(endpoint.key === null ? {} : { env_key: KEY_VARIABLE }) };
  const table = `{${Object.entries(settings).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join(", ")}}`;
  return ["-c", `model_provider=${JSON.stringify(PROVIDER)}`, "-c", `model_providers.${PROVIDER}=${table}`];
};

export const endpointFor = (station: CodexStation): Engine => ({ ...endpoint, safeguards: codexSafeguards(station) });

export const endpoint: Engine = {
  ...codex,
  ...ENDPOINT_SHOWN,
  start(binary: string, request: StartRequest) {
    const reading = readEndpoint(request.environment.BRIGADE_STATION_SETTINGS);
    if ("missing" in reading) throw new Error(`engine ${ENDPOINT_SHOWN.name} cannot start: ${reading.missing.join("; ")}`);
    if (request.privateTemp === undefined) throw new Error(`engine ${ENDPOINT_SHOWN.name} needs a private temporary root for its denied commands`);
    holdToken(reading.endpoint.key ?? undefined);
    const home = privateHome(request.privateTemp, [...DENIED_COMMANDS, ...(request.denied ?? [])]);
    const env = { ...codexEnvironment(request.environment), TMPDIR: request.privateTemp, ...request.relay, CODEX_HOME: home, ...(reading.endpoint.key === null ? {} : { [KEY_VARIABLE]: reading.endpoint.key }) };
    const calibration = { model: reading.endpoint.model, effort: request.calibration.effort };
    const wrapped = request.sandbox(binary, argumentsCodex(calibration, request.write, request.resume, providerArguments(reading.endpoint)), request.cwd, request.write);
    return { command: wrapped.commande, args: wrapped.args, input: request.input, cwd: request.cwd, env, secrets: {}, model: reading.endpoint.model };
  },
  retainCredential(env) {
    holdToken(env[KEY_VARIABLE]);
    const reading = readEndpoint(env.BRIGADE_STATION_SETTINGS);
    if ("endpoint" in reading) holdToken(reading.endpoint.key ?? undefined);
  },
  credentialVariable: "endpoint.keyFile",
  credentialFile: (env) => endpointKeyFile(env.BRIGADE_STATION_SETTINGS),
};
