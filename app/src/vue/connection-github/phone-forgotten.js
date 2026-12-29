// @ts-check

/**
 * @param {{ oublierLeTelephone?: () => Promise<unknown> }} brigade
 * @param {{ reload: () => void }} location
 */
export async function forgetThePhone(brigade, location) {
  await brigade.oublierLeTelephone?.();
  location.reload();
}
