import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1';

function getKey(): Buffer {
  const value = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (!value || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error('CREDENTIAL_ENCRYPTION_KEY must be a 32-byte hex key (64 hex characters)');
  }
  return Buffer.from(value, 'hex');
}

export function encryptSecret(plaintext: string): { ciphertext: string; keyVersion: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: [iv, tag, encrypted].map((part) => part.toString('base64url')).join('.'),
    keyVersion: VERSION
  };
}

export function decryptSecret(ciphertext: string, keyVersion: string): string {
  if (keyVersion !== VERSION) throw new Error(`Unsupported credential encryption key version: ${keyVersion}`);
  const [ivText, tagText, dataText] = ciphertext.split('.');
  if (!ivText || !tagText || !dataText) throw new Error('Malformed encrypted credential');
  const decipher = createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataText, 'base64url')),
    decipher.final()
  ]).toString('utf8');
}
