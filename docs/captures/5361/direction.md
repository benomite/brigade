# Direction for the shared project list (#5362)

**Chosen: B — Grouped: ready, then cannot be read.**

Chef's words: `decision=choose choice=B`, no further comment.

Image: `direction.png`.

## Migration screen
- The prepared list (this computer, this station's `kitchen/projects`, the old station gists) is split in two groups: **Ready**, then a yellow **Cannot be read** group.
- Each row carries a small tag for its source (this computer, this station, phone list).
- A repository this device cannot read (a 404) is **shown and kept** in the yellow group, never dropped, with its 404 reason.
- The screen says that confirming does not move any project to another station.

## Project with no local folder (desktop project bar)
- The project stays in the list with a quiet tag, "no folder on this computer". No alarm colour.

## Unreadable repository (desktop project bar)
- A yellow row that shows its 404, same visual language as the migration screen's yellow group.

## List not up to date (GitHub cannot be reached)
- The bar shows its last list, with a yellow **not up to date** tag that gives the time of the last list.
