export class InvalidConfig extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
    this.name = "InvalidConfig";
  }
}
