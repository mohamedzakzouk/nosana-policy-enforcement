import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;

export async function createProducerCredential(): Promise<{ token: string; hash: string }> {
  const producerSecret = randomBytes(32).toString('base64url');
  const salt = randomBytes(16);
  const derived = (await scrypt(producerSecret, salt, KEY_LENGTH)) as Buffer;
  return {
    token: producerSecret,
    hash: `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`
  };
}

export async function verifyProducerCredential(secret: string, encodedHash: string): Promise<boolean> {
  const [scheme, saltText, hashText] = encodedHash.split('$');
  if (scheme !== 'scrypt' || !saltText || !hashText) return false;

  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(hashText, 'base64url');
    const actual = (await scrypt(secret, salt, expected.length)) as Buffer;
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function safeSecretEquals(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
