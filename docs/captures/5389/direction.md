# Direction — card popup with the conversation (#5400)

**Chosen: B — split popup with a title band across the top.**

The chef's words: "j'imagine plutôt que la card detail s'ouvre en popup plutôt que drawer et le contenu de la card, le context est sur la partie gauche du popup et la conversation avec le second sur la partie droite" (asking for the new sketches), then `decision=choose choice=B` with no further comment. The picked image is `direction.png`.

## What it means for the sheet

- The card opens as a centred popup, no longer the 480px drawer.
- A title band runs across the full width: `parade · #12 · state`, the title on one line, and **Park**, **Send back** and **Close** at its right. The gestures stay in view whatever the thread length.
- Under the band, two columns. **Left (320px)**: the card's facts and text, in this order: rows (epic, waits for), latest refusal, what it asks, history. Nothing is folded. **Right**: the conversation, the widest part.
- "Ask the second" is no longer a button: the field is always there, pinned at the foot of the right column, placeholder `Ask the second about #N…`.

## States of the conversation (right column)

- **Empty**: a dashed note, "Nothing said yet. Your first message starts the second on this card." The field is active. Nothing is started until the first message.
- **Waiting**: the chef's message sits right-aligned, below it a "The second is answering…" line with a yellow dot. The field is disabled (placeholder "Wait for the answer…", Send greyed).
- **Thread**: the chef's messages are right-aligned bubbles; the second's answers are plain text on the left with a "second" label and an accent bar. The field stays below. Closing and reopening the card shows the thread again (app not restarted).
- **Error**: after the chef's message, a red-bordered line "The second could not answer: it did not start." with a **Try again** button inside. The field stays usable.
