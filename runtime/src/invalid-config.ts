// Ce que la cuisine, les portes et le bac à sable partagent pour refuser une configuration : l'erreur qui empêche
// de démarrer. Aucun import : rien ici ne tire le journal de l'ancienne station.
export class InvalidConfig extends Error {
  readonly code: string | undefined; // La cause du refus pour le chef (`sandbox-unusable`…), quand elle est connue.
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
    this.name = "InvalidConfig";
  }
}
