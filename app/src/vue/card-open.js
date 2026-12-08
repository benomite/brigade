// @ts-check
// The sheet laid over the rail: its project, the card clicked (as the last read gives it) and the button that takes the keyboard back
// when it closes. None: the rail is alone. What the view owns (the redraw, the readings, the maps cleared on opening) comes in `env`.

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */
/** @typedef {{ projet: Project, carte: import("../facts.ts").Card, retour: HTMLElement }} Opened */
/** @typedef {{ card: HTMLElement, rail: HTMLElement, forgotten: readonly Map<string, unknown>[], readConversation: (project: Project, ticket: number) => unknown, readActions: (project: Project, card: import("../facts.ts").Card) => unknown, readDetails: (project: Project, card: import("../facts.ts").Card) => unknown, render: () => void }} Env */

/** @param {Env} env */
export function openCardOf(env) {
  const sheet = {
    /** @type {Opened | undefined} */
    one: undefined,
    /** Is the open sheet this ticket's: what comes back for it lands only there. @param {Project} project @param {number} ticket */
    cardOf: (project, ticket) => sheet.one?.projet.nom === project.nom && sheet.one.carte.ticket === ticket,
    /** Opening only reads the conversation: nothing is started before the chef's first message. @param {Project} project @param {import("../facts.ts").Card} cardItem @param {HTMLElement} back */
    open(project, cardItem, back) {
      void env.readConversation(project, cardItem.ticket);
      for (const kept of env.forgotten) kept.delete(`${project.nom}#${cardItem.ticket}`);
      sheet.one = { projet: project, carte: cardItem, retour: back };
      void env.readActions(project, cardItem);
      void env.readDetails(project, cardItem);
      env.card.focus();
    },
    close() {
      const back = sheet.one?.retour;
      sheet.one = undefined;
      env.render();
      if (back !== undefined && env.rail.contains(back)) back.focus();
    },
    /** A new reading redraws the rail: the open sheet takes what it says of its ticket (the same card, the one of the same column if there are two). A missing ticket keeps its sheet; an unchanged sheet is not laid again, and keeps the keyboard.
     * @param {import("../facts.ts").Card[]} cards @param {Map<import("../facts.ts").Card, HTMLElement>} setEntries */
    follow(cards, setEntries) {
      const opened = sheet.one;
      if (opened === undefined || opened.carte.tableau !== undefined) return;
      const { carte: before } = opened;
      const itsOwn = cards.filter(({ ticket }) => ticket === before.ticket);
      const fresh = itsOwn.find(({ attendu: expected }) => expected === before.attendu) ?? itsOwn[0];
      if (fresh === undefined) return;
      opened.retour = setEntries.get(fresh) ?? opened.retour;
      opened.carte = fresh;
      /** @param {import("../facts.ts").Card} setOne */
      const said = (setOne) => JSON.stringify([setOne.fiche, setOne.attend.length > 0]);
      // What decides its gestures changed — a gesture just acted, or the kitchen took it: they are read again.
      /** @param {import("../facts.ts").Card} setOne */
      const decide = (setOne) => JSON.stringify([setOne.ouvrable, setOne.attendu]);
      if (decide(fresh) !== decide(before)) void env.readActions(opened.projet, fresh);
      if (said(fresh) !== said(before)) env.render();
    },
    /** A board card's sheet: the redraw made new card elements, so focus goes back to the new card of the same ticket and column. @param {HTMLElement} grid */
    followBoard(grid) {
      const opened = sheet.one;
      const column = opened?.carte.tableau?.colonne.toLowerCase();
      if (opened === undefined || column === undefined) return;
      const { ticket } = opened.carte;
      const inColumn = /** @type {HTMLElement[]} */ ([...grid.children]).find((one) => one.dataset.colonne?.toLowerCase() === column);
      const voucher = /** @type {HTMLElement[]} */ ([...(inColumn?.querySelectorAll("li") ?? [])]).find((one) => one.dataset.ticket === String(ticket));
      const fresh = /** @type {HTMLElement[]} */ ([...(voucher?.querySelectorAll("button") ?? [])]).find((one) => one.className === "board-card-title");
      if (fresh !== undefined) opened.retour = fresh;
    },
  };
  return sheet;
}
