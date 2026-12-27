// The desktop transport of the shared list gist: the device's own `gh`, as `app/src/stations/github.ts` does.
import { callOfGh, gistTransport, rawByFetch } from "../../../../runtime/src/shared/code-host/github/gist-transport.ts";

export const transportOfGh = (settings: { gh: string; delayMs: number }) => gistTransport(callOfGh(settings.gh, process.env, settings.delayMs), rawByFetch);
