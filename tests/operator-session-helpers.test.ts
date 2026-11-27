import { describe, expect, it } from 'vitest';
import { readCookie, OPERATOR_CSRF_COOKIE, OPERATOR_SESSION_COOKIE } from '../src/auth/operator-session.js';

describe('operator session cookie parsing', () => {
  it('reads and decodes the HttpOnly session cookie', () => {
    expect(readCookie(`${OPERATOR_SESSION_COOKIE}=abc123; theme=dark`, OPERATOR_SESSION_COOKIE)).toBe('abc123');
  });
  it('reads the same-origin CSRF cookie', () => {
    expect(readCookie(`${OPERATOR_CSRF_COOKIE}=a%2Bb`, OPERATOR_CSRF_COOKIE)).toBe('a+b');
  });
  it('rejects malformed cookie values safely', () => {
    expect(readCookie(`${OPERATOR_CSRF_COOKIE}=%E0%A4%A`, OPERATOR_CSRF_COOKIE)).toBeNull();
  });
});
