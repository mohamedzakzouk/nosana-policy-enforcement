import { describe, expect, it } from 'vitest';
import { createProducerCredential, verifyProducerCredential } from '../src/auth/credentials.js';

describe('producer credential storage', () => {
  it('verifies the generated token without storing it in plaintext', async () => {
    const credential = await createProducerCredential();
    expect(credential.hash).not.toContain(credential.token);
    expect(await verifyProducerCredential(credential.token, credential.hash)).toBe(true);
    expect(await verifyProducerCredential(`${credential.token}x`, credential.hash)).toBe(false);
  });
});
