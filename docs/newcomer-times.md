# The time of each step of the newcomer path

For the bench walk on a blank Mac: the app writes the time of each step a newcomer goes through. The demo pull request must be merged
within **15 minutes** of the first opening.

## Where the file is

`newcomer-times.jsonl`, in the folder of the projects file: `~/.config/brigade/newcomer-times.jsonl` (next to `app.json`, or next to the
file `BRIGADE_APP_CONFIG` names). One JSON line per step, each step written once, the first time it happens:

```json
{"step":"first-opening","at":"2026-01-01T10:00:00.000Z","seconds":0}
```

## The steps, in the order of the path

| step | when |
| --- | --- |
| `first-opening` | the app starts on this computer |
| `git-ready`, `gh-ready`, `engine-ready` | Git, GitHub, then the first engine of this computer turn green on the welcome screen (in the order they turn) |
| `demo-offered` | the welcome offers the demo |
| `demo-created` | the demo repository exists on the newcomer's account |
| `kitchen-started` | this computer's kitchen serves the demo |
| `ticket-taken` | a cook took the demo ticket |
| `pr-ready` | the pull request is ready to merge |
| `pr-merged` | the pull request is merged |
| `add-project-opened` | the add-project screen is opened |

## Reading the durations

Each line carries `seconds`: the time since the first opening. The total from first opening to pull request merged is the `seconds` of
the `pr-merged` line, and the time of a step is the difference between two lines:

```sh
grep pr-merged ~/.config/brigade/newcomer-times.jsonl
{"step":"pr-merged","at":"2026-01-01T10:12:30.000Z","seconds":750}
```

Nothing to install on the blank Mac: `cat` the file and read. The bench passes when `pr-merged` is under 900 seconds. To replay the
walk, delete the file with the rest of the blank Mac's state.
