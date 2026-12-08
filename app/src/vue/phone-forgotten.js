// @ts-check

// GitHub refuse la connexion de ce téléphone : elle est effacée, et l'app se rouvre sur la connexion à GitHub.
/** @param {{ oublierLeTelephone?: () => Promise<unknown> }} brigade @param {{ reload: () => void }} location */
export async function forgetThePhone(brigade, location) {
  await brigade.oublierLeTelephone?.();
  location.reload();
}
