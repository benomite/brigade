export type Call = { args: string[]; env: Record<string, string | undefined>; dire: (line: string) => void; redire: (line: string) => void };

export type Command = (call: Call) => void | Promise<void>;

export class Output {
  readonly code: number;
  constructor(code: number) {
    this.code = code;
  }
}

export async function inProcess(command: Command): Promise<void> {
  try {
    await command({ args: process.argv.slice(2), env: process.env, dire: (line) => console.log(line), redire: (line) => console.error(line) });
  } catch (error) {
    if (!(error instanceof Output)) throw error;
    process.exitCode = error.code;
  }
}
