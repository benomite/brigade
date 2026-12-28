// @ts-check

/**
 * @param {any} inMain l'élément qui a le clavier (`document.activeElement`)
 * @param {any} zone ce que la vue redessine : le champ n'est gardé que s'il y est
 * @returns {(setOne?: any) => void} à appeler une fois la zone redessinée
 */
export function keepTheKeyboard(inMain, zone) {
  const field = inMain?.dataset?.champ;
  if (field === undefined || !zone.contains(inMain)) return () => {};
  const key = inMain.dataset.cle;
  const { selectionStart: start, selectionEnd: end, selectionDirection: meaning } = inMain;
  return (setOne = zone) => {
    const resumed = [...setOne.querySelectorAll("input, textarea")].find(
      (/** @type {any} */ oneOf) => oneOf.dataset.champ === field && oneOf.dataset.cle === key,
    );
    if (resumed === undefined) return;
    resumed.focus();
    if (typeof start === "number" && typeof end === "number") resumed.setSelectionRange?.(start, end, meaning ?? undefined);
  };
}
