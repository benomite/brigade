// Ce que les modules de la cuisine, des portes et du bac à sable partagent pour
// refuser une configuration : l'erreur qui empêche de démarrer. Aucun
// import : rien ici ne tire le journal de l'ancienne station.

export class InvalidConfig extends Error {
  // La cause du refus pour le chef (`sandbox-unusable`…), quand elle est connue.
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
    this.name = "InvalidConfig";
  }
}
