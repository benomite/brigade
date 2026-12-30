import { createHash } from "node:crypto";

export const OPCODE = { continuation: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 } as const;
export const CLOSE_NORMAL = 1000;
export const CLOSE_TOO_BIG = 1009;
const HANDSHAKE_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE_BYTES = 1 << 20;
const TWO_BYTE_LENGTH = 126;
const EIGHT_BYTE_LENGTH = 127;

export const acceptKeyOf = (key: string): string => createHash("sha1").update(key + HANDSHAKE_GUID).digest("base64");

export function encodeFrame(opcode: number, payload: Buffer, mask?: Buffer): Buffer {
  const size = payload.length;
  const head = size < TWO_BYTE_LENGTH ? Buffer.from([0x80 | opcode, size]) : size < 0x10000 ? Buffer.from([0x80 | opcode, TWO_BYTE_LENGTH, size >> 8, size & 0xff]) : Buffer.concat([Buffer.from([0x80 | opcode, EIGHT_BYTE_LENGTH]), Buffer.alloc(8)]);
  if (size >= 0x10000) head.writeBigUInt64BE(BigInt(size), 2);
  if (mask === undefined) return Buffer.concat([head, payload]);
  head[1]! |= 0x80;
  return Buffer.concat([head, mask, Buffer.from(payload.map((byte, at) => byte ^ mask[at % 4]!))]);
}

export const closeFrame = (code: number): Buffer => encodeFrame(OPCODE.close, Buffer.from([code >> 8, code & 0xff]));

export type Message = { opcode: number; payload: Buffer };

export function messageReader(onMessage: (message: Message) => void, onTooBig: () => void): (chunk: Buffer) => void {
  let pending = Buffer.alloc(0);
  let fragments: Buffer[] = [];
  let fragmentOpcode: number = OPCODE.text;
  return (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    for (;;) {
      if (pending.length < 2) return;
      const final = (pending[0]! & 0x80) !== 0;
      const opcode = pending[0]! & 0x0f;
      const masked = (pending[1]! & 0x80) !== 0;
      let size = pending[1]! & 0x7f;
      let at = 2;
      if (size === TWO_BYTE_LENGTH) {
        if (pending.length < 4) return;
        size = pending.readUInt16BE(2);
        at = 4;
      } else if (size === EIGHT_BYTE_LENGTH) {
        if (pending.length < 10) return;
        size = Number(pending.readBigUInt64BE(2));
        at = 10;
      }
      if (size > MAX_MESSAGE_BYTES) return onTooBig();
      const maskAt = at;
      if (masked) at += 4;
      if (pending.length < at + size) return;
      const body = pending.subarray(at, at + size);
      const payload = masked ? Buffer.from(body.map((byte, index) => byte ^ pending[maskAt + (index % 4)]!)) : Buffer.from(body);
      pending = pending.subarray(at + size);
      if (opcode >= OPCODE.close) {
        onMessage({ opcode, payload });
        continue;
      }
      if (opcode !== OPCODE.continuation) {
        fragmentOpcode = opcode;
        fragments = [];
      }
      fragments.push(payload);
      if (fragments.reduce((total, one) => total + one.length, 0) > MAX_MESSAGE_BYTES) return onTooBig();
      if (final) {
        onMessage({ opcode: fragmentOpcode, payload: Buffer.concat(fragments) });
        fragments = [];
      }
    }
  };
}
