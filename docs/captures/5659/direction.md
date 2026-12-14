# Direction: the five agent role marks (#5659, chosen in #5723)

**Chosen:** set B of the third round, the explicit shapes with the lime closer (`direction.png`).

The chef's words: "ok pour A, mais les couleurs moins. pass et closer ont la meme, propose d'autres couleurs sur le principe de A" (second round, approving the explicit shapes), then `decision=choose choice=B` on the colours (lime closer).

| Role | Shape | Colour |
| --- | --- | --- |
| manager | clipboard | violet |
| cook | pot with steam | pink |
| pass | magnifier with a check | cyan |
| supervisor | binoculars | brown |
| closer | padlock | lime |

Code: `app/src/vue/components/role-mark/` (`roleMark(doc, role)`), colours in `app/src/colors.ts` (`AGENT_ROLES`) and `app/src/vue/tokens.css` (`--role-*`). The mark carries the role's word as its accessible label and its hover title. Cooks get no mark of their own: every cook shows the cook mark.

## What it means for the screens (applied in other tickets, none uses the marks yet)

- **Rail cards:** the mark replaces the role word on a card's activity line (`Cook is running the tests` shows the cook mark beside the action); a card does not repeat the role in words.
- **Agents tab:** each agent row starts with its role's mark instead of the role name; rows of cooks are told apart by their ticket, never by a name or an avatar.
- **Activity lines:** a line starts with the mark of the role that did or is doing it, and no animation beyond the existing activity indicator.
- A role colour is never a state colour: main green/red, CI and alerts keep their own colours and shapes (`app/test/vue/components/role-mark.test.ts` checks every role colour is at least `DISTINCT` ΔE from them and from each other).
