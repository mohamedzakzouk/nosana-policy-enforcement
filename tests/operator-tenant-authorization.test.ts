import { describe, expect, it } from 'vitest';
import { authorizeTenant, type OperatorSession } from '../src/auth/operator-session.js';

function fakePool(role: 'owner'|'admin'|'viewer'|null) {
  return {
    query: async () => ({ rows: role ? [{ role }] : [], rowCount: role ? 1 : 0 })
  } as never;
}
const session: OperatorSession = {
  sessionId: 'session-1', operatorId: 'operator-1', email: 'operator@example.test', csrfToken: '',
  memberships: []
};

describe('operator tenant authorization', () => {
  it('allows viewers to read but not mutate', async () => {
    expect(await authorizeTenant(fakePool('viewer'), session, 'tenant-a', 'read')).toBe(true);
    expect(await authorizeTenant(fakePool('viewer'), session, 'tenant-a', 'write')).toBe(false);
  });
  it('allows owner and admin to mutate policies', async () => {
    expect(await authorizeTenant(fakePool('owner'), session, 'tenant-a', 'write')).toBe(true);
    expect(await authorizeTenant(fakePool('admin'), session, 'tenant-a', 'write')).toBe(true);
  });
  it('rejects an operator without tenant membership', async () => {
    expect(await authorizeTenant(fakePool(null), session, 'other-tenant', 'read')).toBe(false);
  });
});
