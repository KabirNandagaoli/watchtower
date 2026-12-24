import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_BYTES = 12;
const TAG_BYTES = 16;

function encryptionKey() {
  const configured = process.env.INTEGRATION_ENCRYPTION_KEY?.trim();
  if (!configured) throw new Error("Integration credential encryption is not configured.");
  let key: Buffer;
  if (/^[a-f0-9]{64}$/i.test(configured)) key = Buffer.from(configured, "hex");
  else {
    key = Buffer.from(configured, "base64");
    if (key.toString("base64") !== configured) throw new Error("Integration credential encryption key must be 32 bytes in base64 or hex.");
  }
  if (key.length !== 32) throw new Error("Integration credential encryption key must be 32 bytes in base64 or hex.");
  return key;
}

export function integrationEncryptionIsConfigured() {
  try { encryptionKey(); return true; }
  catch { return false; }
}

export function encryptIntegrationCredential(credential: string) {
  if (!credential) throw new Error("Credential cannot be empty.");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(credential, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptIntegrationCredential(envelope: Uint8Array) {
  const data = Buffer.from(envelope);
  if (data.length <= IV_BYTES + TAG_BYTES) throw new Error("Encrypted integration credential is invalid.");
  const key = encryptionKey();
  const iv = data.subarray(0, IV_BYTES);
  const tag = data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = data.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
