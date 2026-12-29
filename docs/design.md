# Design rules

The app is the design reference. Values live in code and are never copied here: `app/src/vue/tokens.css` for the skin, `app/src/colors.ts` for project colors, `app/src/vue/components/` for patterns. No other file writes a color, text size, spacing or radius (`app/test/skin.test.ts`). A pattern used on two screens is a component. The old mockups are gone; this page is enough to build from.

## 1. Color: each one has one job

**The color says which project you are in. Cream says a human must act.** Color is never the only signal: a shape or a word goes with it.

| Use | Token or source |
|---|---|
| Project | `--teinte` (its tile in the left bar, from the `onglet` color) and `--accent` (its space: the line above its space and its second, its name, the line under the open tab, the recommended button) |
| A human must act | `--human` with `--human-ink`, filling large cards. The question at the top of a project has only a `--line-human` outline |
| Unusual, still handled by the kitchen | the state yellow, always with a triangle and text |
| Everything else | neutral surfaces, lines and text. Columns have no color: six of equal width, whatever the project color |

- Red is for errors and for removing something: `--rouge-clair` for its text and `--rouge` for its line, in the error line (`components/line-error/`) and in `Remove from the app…`. A confirmation (`components/confirmation/`) is neutral, a raised surface with a `--line-control` rule, whatever it confirms. The other state colors stay where a component gives them a meaning, never on board cards.
- Outside a project, the accent is close to cream: on Home it only marks focus and the selected item. Cream fills only cards and count pills that need a human.
- Surfaces, from deepest: `--surface-second`, `--surface-bar`, `--surface-page`, `--surface-raised`, `--surface-card`, `--surface-selected`. Lines: `--line`, `--line-list` in lists, `--line-control` around secondary buttons and fields. Text: `--text`, `--text-soft`, `--text-muted`. Text on a project color: `--ink-on-project`.
- A project name is text in its color only on the page, left-bar and second surfaces. On a raised, medium or selected surface some palette colors are too dark to read, so the name is normal text with a square of the project color beside it.
- The terminal has its own two colors, kept from before: `--surface-terminal` for its background and `--text-terminal` for its text (4.5:1 or more, `app/test/skin.test.ts`). The shells in the second and the terminal read nothing else.
- Contrast: every text token reads at 4.5:1 or more on every surface, and so does `--ink-on-project` on every palette color, which is also at least `DISTINCT` away from cream (`app/test/skin.test.ts`). A custom project color close to cream is warned about; so is one under which the ink is hard to read. It is kept either way (`app/src/colors.ts`).

**Home** (spec 7.3, `app/src/vue/home/`): the head says `N cooks at work on M projects` and `N tickets need a human` (the first with its answer buttons, the others as cream cards naming their project). Rows follow the left bar's order: 52px active, 38px quiet; a project held, stuck, paused or not read is never quiet, and one not read says so in yellow with the time of its last reading and is not counted. `--accent` never fills an area on Home.

**Home on a phone** (under 720px): the same Home in one column, head first, then the projects; a project row wraps its sentence under its name and is at least 44px high. Every question is a cream card to tap and opens full screen with a `Back to Home` button and the TODO card; only the first question of the desktop is answered in place. Body text is 15px, a context line 13px, the answer field 16px (`--size-field`).

## 2. Type and space

Archivo for the interface; JetBrains Mono only for what is copied as is (ticket numbers, paths, commands). Desktop text uses the `--taille-*` sizes, plus `--size-page` for a page's main sentence. On a phone, body text is at least 15px, 13px only for context lines, fields 16px, targets at least 44px. Spacing uses the `--pas-*` steps, and radius `--radius-card` for cards and `--rayon-bouton` for buttons, fields and blocks.

**The narrow project page** (a phone, or a window under 720px; `app/src/vue/project/narrow/`): the six columns are a 3x2 grid of tiles of at least 56px, always in view, with their counts. The chosen tile carries a line in the project accent (a line, not a fill) and a check mark drawn in borders. Under the grid, the chosen column's cards are the card of section 3 at full width, large first, then medium, then small, body text at 15px and context lines at 13px.

## 3. One card, three sizes

The size depends on importance, never on the column. Inside a card (the chef chose this card on 2026-12-05): the title, under it a summary (the first line of prose of the ticket; a served card says `Merged 25 min ago.`), then every fact the card has as small tags in one row. The title shows on up to three lines, and in full on hover and in the sheet. Board columns are at least 206px wide: the row scrolls sideways when the second is open, and with it folded all six fit at 1440px. Every view shows the same six columns, in the same order, under the same names; the row shows whole columns only, starts at the first one, and names the columns it hides on each side.

| Size | When | Look |
|---|---|---|
| Large | A human must act, in any column | Cream, full title, one action: `Answer`, `Choose a direction`, `Review`, `Review and merge` or `See what to do` |
| Medium | The ticket is moving or can be taken | Card surface, three-line title, summary, tags |
| Small | A record: served, set aside, held by another ticket, or not ready | No background, a thin line, three-line title, summary, tags |

- In each column, large cards come first, then medium, then small. Within a size, the kitchen's order stays. Every ticket keeps a card and is counted.
- **The board rule changed by the chef's choice (2026-12-05)**: the tags show every fact, not one: time in its column (none in Served), PR, changed lines, try (`try 2 of 3`; `last try · 3 of 3` in yellow), `urgent`, `longer than usual` (yellow, with a triangle), and `waits for #N` on a held card. Columns stay neutral; cream stays for a human to act and is used for nothing else.
- **The Backlog tells the kinds apart (the chef chose sketch B on 2026-12-06)**: no grouping, the order stays by priority. A Backlog card opens with its kind, a small mark and a word, read from the ticket's labels: a square and `Bug` (`bug`, `fix`), a diamond and `Product need` (`product`, `feature`), a dot and `Information` (`information`, `info`), a dashed circle and `Idea · later` (`idea`). An idea is also drawn quieter (a dashed border, lighter words), so it never looks like work the kitchen is about to take; it stays in the Backlog and is counted. Any other card has no kind: it is work waiting to start. Only the Backlog shows a kind; the marks are neutral (no color), and cream stays for a human to act.
- A Cooking card shows its cook's plan under its summary: one short line per step, a check for done, a turning ring for in progress, a clock for next, drawn in borders and neutral; no plan, no list.
- One component draws the card (`app/src/vue/components/card/`). A click, or Enter, on its title opens its sheet; its number opens its issue. The epic's name is small, on large and medium cards. `Served` has one subheading, `Not released yet · N`. A held card says `waits for #N`.
- `Awaiting others` and the answers kept after a card left TODO use the same component, with no card of their own: a medium card (large when it asks the chef something) with a line of words, then `awaits <logins>`; a kept answer is a large card with the question it asked and the text to copy or dismiss.
- A card never shows a CI state. Its action leads to the question or the full-screen review; it does not repeat the answer buttons.
- **The TODO card** is this component, large and cream, with the body of one form (`app/src/vue/components/card/todo.js`, the `todo` variant): a question (the recommended choice first, filled with the ink, its reason beside it; the others outlined; free text folded behind a quiet button), a merge (the PR, the protected files in mono, `Merge`, `Read the change`, a field to ask for a change), a `human` task (`See what to do on GitHub`), and the sending, sent and not sent forms. A card that takes files (its park names a branch) adds under the field `Add files` (the system file picker, on the computer and on the phone), the files attached (name, size, `Remove`) and the files it asks for, each `given` or `missing` with its own `Add`; a missing file or one over 100 MB is said under the field and nothing is sent, and a read-only project shows none of it. Sending and sent are small cards (a thin line): `Sending "<answer>"…`, then two lines, the answer and where it stands. Not sent says `Nothing was sent. Your answer is still here.` only when nothing was written, with `Try again` and `Change my answer`; after a partial write it says what may be written, with `Try again` only. Buttons on the cream use `--human-ink`; the card uses only the new tokens and has no em dash.
- **A screen change** (`app/src/vue/components/screen-change/`) is the one way the view shows a screen before and after, in the design review and on the card to look at alike: its name and what changed (`Changed`, `New screen`, `Removed`), its note, then its images on the second surface. On a computer before and after are side by side, with `Side by side`, `Before` and `After` to show one; on a phone one image at a time, `Before` or `After`. A new or removed screen shows its only image and says why; an image that cannot be read says `This image could not be read.` and its reason in words, with `Try again` where the screen can be read again (the review).
- **The card to look at** (`app/src/vue/todo/look.js`) is not a TODO card: it is a medium card in its own list, `To look at (N)`, next to the TODO and under the questions on Home, never counted in `awaiting you` or `need a human`, and it blocks nothing. It shows the ticket (`#N` and its title, a link), the merged delivery (`PR #N merged`, a link), the screens before and after (the screen change below), or, for a change with no screen (a risk zone), the kitchen's sentence that names it, a field `Remark` and two buttons, `Send remark` and `Dismiss` (quiet). `Dismiss` removes the card at once. A remark files a new ticket and removes the card. When it fails it says `Nothing was sent. Your remark is still here.` (or, when GitHub did not confirm, that it may have been sent) and the button reads `Try again`; a retry never files twice. A project in read-only shows no button.

## 4. States and words

- A state is told by its shape before its color (`app/src/vue/components/pill/`). A state word the app does not know is shown as is, with no color.
- One word per thing, from `app/src/vue/lexicon/lexicon.js`; a view imports it and never copies it (`app/test/lexicon.test.ts`). Interface text has no em dash.
- Names, notes, questions and reasons are shown as text, never as markup.

## 4b. Settings

Two raised blocks and a removal, in this order (`app/src/vue/settings/`). **In this app** holds what the app keeps and applies as soon as it changes: the label in the bar, the tile and space colors, the menu bar or notification area; none has a `Save`. A color row shows the color worn, its dot and its name; its palette is folded behind `Change`. Every row's label starts with a capital. **In the repository** is the project sheet, shared by the project, with its `Save`; it is absent where the project's files cannot be read, or where the project has no sheet. `Remove from the app…` comes last, in red, and asks for a `Yes` before it acts. A color warning is a line under its row, as in section 1; the color is kept. The design setting is in the repository and changes by a pull request: the app has no control for it.

## 5. What a visual change must deliver

- The change uses tokens and components. A new value goes into `tokens.css` or `colors.ts`, with its contrast checked, and a pattern used twice becomes a component.
- **Components are read before a screen is written**: the gallery's component page (`capture --gallery <dir>`, page `components`) and the list of `app/src/vue/components/`. A use similar to an existing one reuses its component; a new shared use creates its component in `app/src/vue/components/`, never inside a screen (a screen's folder holds only that screen; `app/src/vue/` has nothing loose at its root besides the view's entry), with its states on the gallery's component page. A card of the app is a variant of `components/card/`.
- The gallery shows every screen and every component in all its states: the tool `capture --gallery <dir>` writes the PNGs and an `index.html` beside them (exit 1 if a scenario fails). It is generated on demand, never committed; a component folder with no section on its page (`scripts/capture-ecran/components.html`) fails the tests.
- Before and after captures of every screen it touches, taken with the tools `capture` and `drive` (run in your own sandbox, on your worktree: they show your change) at 1440px and at 390px for a screen that has a phone layout. A screen the change should not touch must give the same PNG, byte for byte.
- Text is checked on each surface it lands on, and a project color is checked on at least a dark one (cobalt), a pale one (peach, mint) and the others by the palette test.
- The docs it makes wrong are updated in the same delivery: `docs/app.md` and `docs/glossary.md`.
- Each new check is proved by breaking the code it guards, and the report says how.

## 6. Where the design is decided

The reasoning behind these rules is in `docs/superpowers/specs/2026-11-29-app-design-and-review-design.md`, and the order of work in `docs/superpowers/plans/2026-11-29-app-design-and-review.md`.
