# Direction for epic #5759 — adding a project on GitLab

**Chosen: C — Start from the project** (see `direction.png`).

The chef's words: `decision=choose choice=C`, with no further comment.

## What it means for each screen

- **Add a project**: today's screen, plus a `GitHub | GitLab` switch at the top. GitHub stays the default, so the common GitHub flow does not change.
- **Signing in to GitLab**: happens on that screen, only when GitLab is picked and the chef is not yet signed in. Nothing asks for GitHub sign-in when neither tickets nor code are on GitHub.
- **Where tickets and code live**: tickets follow the code by default (the picked service holds both). Mixing (tickets on one provider, code on the other) is one deliberate extra choice, shown only when the chef asks for it; it then asks for the sign-in and project of each provider that needs them.
- **Picking the project**: the list shows gitlab.com projects when GitLab is the service picked, GitHub repositories otherwise.
- **Project card**: one chip when one service holds both tickets and code; two chips (tickets, code) when they are mixed.
