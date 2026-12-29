// @ts-check

/**
 * @param {any} inMain
 * @param {any} zone
 * @returns {(setOne?: any) => void}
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
