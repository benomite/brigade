# What leaves the machine

For a project that declares `"engines"` in `.brigade/kitchen.json`, this page says what still goes out of the station while its agents work, and what never does. The app shows the same list in the project's Settings, in a row named "what leaves the machine".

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

## What opens on the station

A station paired with the app opens **one port**, `7443` by default (`BRIGADE_TERMINAL_PORT` in the station's environment changes it), for the phone's Second tab. On a Linux station installed by the package, `brigade-station-terminal.socket` listens on it outside the station unit's filter and passes the socket to the station (`LISTEN_FDS`): the station unit keeps `IPAddressDeny=any` / `IPAddressAllow=localhost`, so what comes in is this one port and what goes out is unchanged. It is a WebSocket over TLS at `/second/<project>`, and nothing is served in clear text.

- **Who can use it**: a connection whose `Authorization: Bearer <token>` is a GitHub token of the account the station runs under (the station asks GitHub `GET /user` and compares the account with its own `gh` login). Any other connection gets 401 and is logged in the station's journal with its address, never its token; repeated failures from one address are slowed down. The certificate is made once by the station and kept in `<BRIGADE_STATION_DIR>/terminal/`; the phone trusts it only by its fingerprint, which the station publishes in its gist's `terminal.json` with the port and its addresses (`BRIGADE_TERMINAL_ADDRESSES` adds names, such as a VPN's).
- **What goes through it**: the keys the phone types and its screen size, and the screen of the project's second (`runtime/commands/second.ts`) running on the station, as JSON text frames. The second does what it does on the computer; its engine calls leave through the same relay as before. A project the station does not serve gets 404, and a project has one session: a new connection replaces the old one.

## Where it is decided

The list is never written by hand. It is built from the declarations and the station's engine settings by `shownKitchenSettings` (`runtime/src/shared/kitchen-settings-of-project.ts`), from the same rules the relay applies (`runtime/src/shared/host-rules.ts`, `runtime/src/station/door-log.ts`). `runtime/test/what-leaves-the-machine.test.ts` compares the list with the relay's, for a remote engine, a local one and tools.

See [`stations-and-declarations.md`](stations-and-declarations.md) for what a project declares, and [`runtime/isolation-and-network-filter.md`](runtime/isolation-and-network-filter.md) for the filter itself.
