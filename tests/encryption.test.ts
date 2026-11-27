import { beforeEach, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/security/encryption.js';

beforeEach(() => { process.env.CREDENTIAL_ENCRYPTION_KEY = 'a'.repeat(64); });

describe('operator credential encryption', () => {
  it('round trips an API key with AES-256-GCM', () => {
    const value = 'nosana-test-api-key-value';
    const encrypted = encryptSecret(value);
    expect(encrypted.ciphertext).not.toContain(value);
    expect(decryptSecret(encrypted.ciphertext, encrypted.keyVersion)).toBe(value);
  });
  it('rejects ciphertext tampering', () => {
    const encrypted = encryptSecret('secret-key');
    const original = encrypted.ciphertext;
    const tampered = (original[0] === 'A' ? 'B' : 'A') + original.slice(1);
    expect(() => decryptSecret(tampered, encrypted.keyVersion)).toThrow();
  });
});
