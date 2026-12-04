# Direction chosen for the project page (epic #5275)

**Choice: C, "Epics as one band".**

The chef's answer, exactly: `decision=choose choice=C`, with no further comment.

Question asked: "How should the top of the new project page be laid out?" The image is `direction.png`.

## What it means

- **Top of the project.** The order is the one `direction.png` shows, which the chef chose: the state line first (for example `3 cooks at work. Main is green.`, the last merge and the age of the reading), then the first question waiting for the chef, full width (outlined `#d8d2c6`, with its buttons). This differs from the order of spec 7.1 (question, then state line); the chosen image wins, so follow it. Then the three epic groups (Moving, Waiting for a human, Parked) sit side by side in one band, each labelled and counted. This is the shortest top and leaves the most room for the board. Each group has a narrow column, so long reasons wrap: keep them short and let them wrap rather than truncate.
- **Cards.** Three sizes as in spec 6.3: large cream for a human, medium, small record, with at most one key fact.
- **Board.** Six neutral columns at equal width plus the second panel, fitting in 1440px. The board starts high, right under the band.
- **Sheet.** The 480px ticket sheet of spec 7.2 opens over the second panel.

Only the new tokens (`app/src/vue/tokens.css`, `docs/design.md`); no em dash in interface text.
