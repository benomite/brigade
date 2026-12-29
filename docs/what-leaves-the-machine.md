# What leaves the machine

For a project that declares `"engines"` in `.brigade/kitchen.json`, this page says what still goes out of the station while its agents work, and what never does. `shownKitchenSettings` shows the same list in a row named "what leaves the machine" when it is given the calculation; the app does not give it yet.

## What goes out

An agent of the project reaches the network only through the station's relay (the "door"). The relay lets through:

- **the code host**: `github.com` and `githubusercontent.com`, or `gitlab.com` for a project on GitLab;
- **the Claude API**: `anthropic.com`, `claude.ai` and `claude.com`;
- **the model endpoint**, when the station runs one: its host, or "the station itself" when the model is served on the station, which needs no host;
- **each tool host** the project declares in `.brigade/tools.json` (the `hosts` of each tool).

Nothing else goes out. A connection to any other host is refused and logged.

## What never goes out

- The project's code, to an engine the project does not allow in `"engines"`: no agent of the project starts on another engine, the station's fallback included.
- A secret's value: the project declares only its name.
- Any host that is not in the list above, and any bare address.

## Where it is decided

The list is never written by hand. It is built from the declarations and the station's engine settings by `whatLeavesTheMachine` (`runtime/src/what-leaves/what-leaves-the-machine.ts`), from the same rules the relay applies (`runtime/src/sandbox/network.ts`, `runtime/src/station/door-log.ts`). `runtime/test/what-leaves-the-machine.test.ts` compares the list with the relay's, for a remote engine, a local one and tools.

See [`stations-and-declarations.md`](stations-and-declarations.md) for what a project declares, and [`runtime/isolation-and-network-filter.md`](runtime/isolation-and-network-filter.md) for the filter itself.
