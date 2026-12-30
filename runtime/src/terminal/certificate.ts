import { X509Certificate, createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeSecret } from "../engine/index.ts";

export type Certificate = { key: string; cert: string; fingerprint: string };

const SEQUENCE = 0x30;
const SET = 0x31;
const INTEGER = 0x02;
const BIT_STRING = 0x03;
const OBJECT_IDENTIFIER = 0x06;
const UTF8_STRING = 0x0c;
const UTC_TIME = 0x17;
const EXPLICIT_VERSION = 0xa0;
const X509_VERSION_3 = 2;
const ECDSA_WITH_SHA256 = "2a8648ce3d040302";
const COMMON_NAME = "550403";
const SUBJECT = "brigade-station";
const VALID_BEFORE_MS = 86_400_000;
const VALID_YEARS = 20;

function lengthOf(size: number): Buffer {
  if (size < 0x80) return Buffer.from([size]);
  if (size < 0x100) return Buffer.from([0x81, size]);
  return Buffer.from([0x82, size >> 8, size & 0xff]);
}

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), lengthOf(body.length), body]);
};

const utcTime = (date: Date): Buffer => der(UTC_TIME, Buffer.from(`${date.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`));
const algorithm = (): Buffer => der(SEQUENCE, der(OBJECT_IDENTIFIER, Buffer.from(ECDSA_WITH_SHA256, "hex")));
const subjectName = (): Buffer => der(SEQUENCE, der(SET, der(SEQUENCE, der(OBJECT_IDENTIFIER, Buffer.from(COMMON_NAME, "hex")), der(UTF8_STRING, Buffer.from(SUBJECT)))));
const pem = (label: string, body: Buffer): string => `-----BEGIN ${label}-----\n${body.toString("base64").replace(/(.{64})/g, "$1\n").replace(/\n$/, "")}\n-----END ${label}-----\n`;

function selfSigned(now: Date): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x01;
  const until = new Date(now);
  until.setUTCFullYear(until.getUTCFullYear() + VALID_YEARS);
  const body = der(
    SEQUENCE,
    der(EXPLICIT_VERSION, der(INTEGER, Buffer.from([X509_VERSION_3]))),
    der(INTEGER, serial),
    algorithm(),
    subjectName(),
    der(SEQUENCE, utcTime(new Date(now.getTime() - VALID_BEFORE_MS)), utcTime(until)),
    subjectName(),
    publicKey.export({ type: "spki", format: "der" }),
  );
  const signature = sign("sha256", body, privateKey);
  const certificate = der(SEQUENCE, body, algorithm(), der(BIT_STRING, Buffer.concat([Buffer.from([0]), signature])));
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), cert: pem("CERTIFICATE", certificate) };
}

export const fingerprintOf = (cert: string): string => `sha256:${createHash("sha256").update(new X509Certificate(cert).raw).digest("hex")}`;

function kept(keyFile: string, certFile: string): { key: string; cert: string } | null {
  try {
    const key = readFileSync(keyFile, "utf8");
    const cert = readFileSync(certFile, "utf8");
    return new X509Certificate(cert).checkPrivateKey(createPrivateKey(key)) ? { key, cert } : null;
  } catch {
    return null;
  }
}

export function certificateOf(stationDir: string, now: () => Date = () => new Date()): Certificate {
  const folder = join(stationDir, "terminal");
  const keyFile = join(folder, "key.pem");
  const certFile = join(folder, "cert.pem");
  const pair = kept(keyFile, certFile) ?? (() => {
    mkdirSync(folder, { recursive: true });
    const made = selfSigned(now());
    writeSecret(keyFile, made.key);
    writeFileSync(certFile, made.cert);
    return made;
  })();
  return { ...pair, fingerprint: fingerprintOf(pair.cert) };
}
