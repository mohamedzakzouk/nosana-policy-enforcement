import { randomBytes } from 'node:crypto';
import type { FastifyRequest, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { constantTimeEquals, sha256Hex } from './operator-passwords.js';

export const OPERATOR_SESSION_COOKIE = 'nosana_operator_session';
export const OPERATOR_CSRF_COOKIE = 'nosana_operator_csrf';
export const OPERATOR_SESSION_TTL_SECONDS = 8 * 60 * 60;

export type OperatorSession = {
  sessionId: string;
  operatorId: string;
  email: string;
  csrfToken: string;
  memberships: Array<{ tenant_id: string; tenant_name: string; role: 'owner' | 'admin' | 'viewer' }>;
};

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      try { return decodeURIComponent(part.slice(separator + 1).trim()); }
      catch { return null; }
    }
  }
  return null;
}

export function setOperatorCookies(reply: FastifyReply, token: string, csrfToken: string, production: boolean): void {
  const secure = production ? '; Secure' : '';
  reply.header('Set-Cookie', [
    `${OPERATOR_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${OPERATOR_SESSION_TTL_SECONDS}${secure}`,
    `${OPERATOR_CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; Path=/; SameSite=Strict; Max-Age=${OPERATOR_SESSION_TTL_SECONDS}${secure}`
  ]);
}

export function clearSessionCookie(reply: FastifyReply, production: boolean): void {
  const secure = production ? '; Secure' : '';
  reply.header('Set-Cookie', [
    `${OPERATOR_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`,
    `${OPERATOR_CSRF_COOKIE}=; Path=/; SameSite=Strict; Max-Age=0${secure}`
  ]);
}

export async function createOperatorSession(pool: Pool, operatorId: string): Promise<{ token: string; session: OperatorSession }> {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + OPERATOR_SESSION_TTL_SECONDS * 1000);
  const { rows } = await pool.query<{ id: string; email: string }>(
    `SELECT id,email FROM operator_users WHERE id=$1 AND status='ACTIVE'`, [operatorId]
  );
  const operator = rows[0];
  if (!operator) throw new Error('OPERATOR_NOT_ACTIVE');
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO operator_sessions(operator_id,session_token_hash,csrf_token_hash,expires_at)
     VALUES($1,$2,$3,$4) RETURNING id`,
    [operatorId, sha256Hex(token), sha256Hex(csrfToken), expiresAt]
  );
  const memberships = await loadMemberships(pool, operatorId);
  return {
    token,
    session: { sessionId: inserted.rows[0]!.id, operatorId, email: operator.email, csrfToken, memberships }
  };
}

export async function resolveOperatorSession(pool: Pool, request: FastifyRequest): Promise<OperatorSession | null> {
  const token = readCookie(request.headers.cookie, OPERATOR_SESSION_COOKIE);
  if (!token || token.length < 32) return null;
  const result = await pool.query<{ session_id: string; operator_id: string; email: string }>(
    `SELECT s.id AS session_id,u.id AS operator_id,u.email
     FROM operator_sessions s JOIN operator_users u ON u.id=s.operator_id
     WHERE s.session_token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW() AND u.status='ACTIVE'`,
    [sha256Hex(token)]
  );
  const row = result.rows[0];
  if (!row) return null;
  await pool.query(`UPDATE operator_sessions SET last_seen_at=NOW() WHERE id=$1`, [row.session_id]);
  return {
    sessionId: row.session_id,
    operatorId: row.operator_id,
    email: row.email,
    csrfToken: readCookie(request.headers.cookie, OPERATOR_CSRF_COOKIE) ?? '',
    memberships: await loadMemberships(pool, row.operator_id)
  };
}

export async function verifyCsrf(pool: Pool, request: FastifyRequest, session: OperatorSession): Promise<boolean> {
  const headerToken = request.headers['x-csrf-token'];
  if (typeof headerToken !== 'string' || headerToken.length < 32) return false;
  const cookieToken = readCookie(request.headers.cookie, OPERATOR_CSRF_COOKIE);
  if (!cookieToken || !constantTimeEquals(headerToken, cookieToken)) return false;
  const result = await pool.query<{ csrf_token_hash: string }>(
    `SELECT csrf_token_hash FROM operator_sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>NOW()`,
    [session.sessionId]
  );
  const expected = result.rows[0]?.csrf_token_hash;
  return Boolean(expected && constantTimeEquals(sha256Hex(headerToken), expected));
}

export async function revokeOperatorSession(pool: Pool, request: FastifyRequest): Promise<void> {
  const token = readCookie(request.headers.cookie, OPERATOR_SESSION_COOKIE);
  if (!token) return;
  await pool.query(`UPDATE operator_sessions SET revoked_at=NOW() WHERE session_token_hash=$1 AND revoked_at IS NULL`, [sha256Hex(token)]);
}

export async function loadMemberships(pool: Pool, operatorId: string): Promise<OperatorSession['memberships']> {
  const { rows } = await pool.query<OperatorSession['memberships'][number]>(
    `SELECT m.tenant_id,t.name AS tenant_name,m.role
     FROM operator_tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
     WHERE m.operator_id=$1 ORDER BY t.name`, [operatorId]
  );
  return rows;
}

export async function authorizeTenant(pool: Pool, session: OperatorSession, tenantId: string, requiredRole: 'read' | 'write' = 'read'): Promise<boolean> {
  const { rows } = await pool.query<{ role: 'owner' | 'admin' | 'viewer' }>(
    `SELECT role FROM operator_tenant_memberships WHERE operator_id=$1 AND tenant_id=$2`,
    [session.operatorId, tenantId]
  );
  const role = rows[0]?.role;
  if (!role) return false;
  return requiredRole === 'read' || role === 'owner' || role === 'admin';
}
