import { describe, expect, it } from 'vitest';
import { hashOperatorPassword, verifyOperatorPassword, sha256Hex, constantTimeEquals } from '../src/auth/operator-passwords.js';

describe('operator password security', () => {
  it('hashes and verifies passwords without storing plaintext', async () => {
    const password = 'correct horse battery staple 2026';
    const hash = await hashOperatorPassword(password);
    expect(hash).not.toContain(password);
    expect(await verifyOperatorPassword(password, hash)).toBe(true);
    expect(await verifyOperatorPassword('incorrect password', hash)).toBe(false);
  });
  it('rejects short passwords', async () => {
    await expect(hashOperatorPassword('too-short')).rejects.toThrow(/12 and 256/);
  });
  it('provides deterministic hashes and constant-time equality semantics', () => {
    expect(sha256Hex('abc')).toBe(sha256Hex('abc'));
    expect(constantTimeEquals('a', 'a')).toBe(true);
    expect(constantTimeEquals('a', 'b')).toBe(false);
  });
});
