// @ts-check

/** @typedef {import("../../../bar.ts").Shown["projets"][number]} Project */
/** @typedef {{ project: Project, card: import("../../../facts.ts").Card, back: HTMLElement }} Opened */
/** @typedef {{ card: HTMLElement, rail: HTMLElement, forgotten: readonly Map<string, unknown>[], readConversation: (project: Project, ticket: number) => unknown, readActions: (project: Project, card: import("../../../facts.ts").Card) => unknown, readDetails: (project: Project, card: import("../../../facts.ts").Card) => unknown, render: () => void }} Env */

/** @param {Env} env */
export function openCardOf(env) {
  const sheet = {
    /** @type {Opened | undefined} */
    one: undefined,
    /**
     * @param {Project} project
     * @param {number} ticket
     */
    cardOf: (project, ticket) => sheet.one?.project.nom === project.nom && sheet.one.card.ticket === ticket,
    /**
     * @param {Project} project
     * @param {import("../../../facts.ts").Card} cardItem
     * @param {HTMLElement} back
     */
    open(project, cardItem, back) {
      void env.readConversation(project, cardItem.ticket);
      for (const kept of env.forgotten) kept.delete(`${project.nom}#${cardItem.ticket}`);
      sheet.one = { project, card: cardItem, back };
      void env.readActions(project, cardItem);
      void env.readDetails(project, cardItem);
      env.card.focus();
    },
    close() {
      const back = sheet.one?.back;
      sheet.one = undefined;
      env.render();
      if (back !== undefined && env.rail.contains(back)) back.focus();
    },
    /**
     * @param {import("../../../facts.ts").Card[]} cards
     * @param {Map<import("../../../facts.ts").Card, HTMLElement>} setEntries
     */
    follow(cards, setEntries) {
      const opened = sheet.one;
      if (opened === undefined || opened.card.tableau !== undefined) return;
      const { card: before } = opened;
      const itsOwn = cards.filter(({ ticket }) => ticket === before.ticket);
      const fresh = itsOwn.find(({ attendu: expected }) => expected === before.attendu) ?? itsOwn[0];
      if (fresh === undefined) return;
      opened.back = setEntries.get(fresh) ?? opened.back;
      opened.card = fresh;
      /** @param {import("../../../facts.ts").Card} setOne */
      const said = (setOne) => JSON.stringify([setOne.fiche, setOne.attend.length > 0]);
      /** @param {import("../../../facts.ts").Card} setOne */
      const decide = (setOne) => JSON.stringify([setOne.ouvrable, setOne.attendu]);
      if (decide(fresh) !== decide(before)) void env.readActions(opened.project, fresh);
      if (said(fresh) !== said(before)) env.render();
    },
    /** @param {HTMLElement} grid */
    followBoard(grid) {
      const opened = sheet.one;
      const column = opened?.card.tableau?.colonne.toLowerCase();
      if (opened === undefined || column === undefined) return;
      const { ticket } = opened.card;
      const inColumn = /** @type {HTMLElement[]} */ ([...grid.children]).find((one) => one.dataset.colonne?.toLowerCase() === column);
      const voucher = /** @type {HTMLElement[]} */ ([...(inColumn?.querySelectorAll("li") ?? [])]).find((one) => one.dataset.ticket === String(ticket));
      const fresh = /** @type {HTMLElement[]} */ ([...(voucher?.querySelectorAll("button") ?? [])]).find((one) => one.className === "board-card-title");
      if (fresh !== undefined) opened.back = fresh;
    },
  };
  return sheet;
}
