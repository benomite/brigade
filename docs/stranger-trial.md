# The stranger trial

The trial plays Brigade's install as someone who knows nothing about it: from the repository page to a ticket of the trier's own repository served by a cook. It runs on a fresh virtual machine, macOS on Apple silicon, or Linux with systemd on any computer that can run a virtual machine (Linux, macOS or Windows host, x86_64 or arm64).

## Set up the machine

`scripts/stranger-trial/stranger-trial.sh macos` or `scripts/stranger-trial/stranger-trial.sh linux` creates the machine and destroys it when you leave (usage in [`scripts/README.md`](../scripts/README.md)). Each run is a new machine: replaying the trial is running the script again.

The machine holds nothing of Brigade, Git, `gh` or `claude` beyond what the OS image ships.

## The protocol

- **Starts** at the repository page of Brigade, opened in the machine's browser.
- **Uses** only that page and the pages it links, a GitHub (or gitlab.com) account and an engine account (the one `claude` signs in with).
- **Never reads the source**: no file of the repository is opened to find out what to do. If the pages do not say it, that is a snag.
- **Ends** when a ticket of the trier's own repository is served: a cook took it and its pull request (or merge request) exists.

## Recording a snag

Each time the trier is stopped, misled or has to guess, one ticket per snag, with:

- **the step**: where in the pages the trier was, and the page's address;
- **what was seen**: the words on screen, the error, the wait;
- **what was expected**: what the trier thought would happen.

A snag is recorded when it happens, before going on. A step passed by guessing is a snag too.

## The report

The report goes to `docs/stranger-trial/<YYYY-MM-DD>-<os>.md` (`<os>` is `macos` or `linux`). It holds:

- the machine (OS and version, the script's machine name);
- the **step times**, read from `newcomer-times.jsonl` of the machine (`~/.config/brigade/newcomer-times.jsonl`, see [`newcomer-times.md`](newcomer-times.md)): one line per step with its `seconds` since the first opening, and the time of a step as the difference between two lines. `cat` the file and copy the lines into the report; the total is the `seconds` of `pr-merged`, which should stay under 900;
- the list of the snag tickets, each with its number and one line;
- whether the trial ended, and if not, at which step it stopped.

The machine is destroyed when the trier leaves: the report is written before.
