import 'dotenv/config';

function askLine(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let value = '';
    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (text.includes('\u0003')) { cleanup(); reject(new Error('Cancelled')); return; }
      if (text.includes('\n') || text.includes('\r')) { cleanup(); process.stdout.write('\n'); resolve(value.trim()); return; }
      value += text;
      process.stdout.write(text);
    };
    const cleanup = () => process.stdin.off('data', onData);
    process.stdin.on('data', onData);
    process.stdin.resume();
  });
}

function askSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Hidden password input requires an interactive terminal.');
  }
  process.stdout.write(prompt);
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3) { cleanup(); process.stdout.write('\n'); reject(new Error('Cancelled')); return; }
        if (byte === 13 || byte === 10) { cleanup(); process.stdout.write('\n'); resolve(value); return; }
        if (byte === 127 || byte === 8) { value = value.slice(0, -1); continue; }
        if (byte >= 32) value += String.fromCharCode(byte);
      }
    };
    const cleanup = () => { stdin.off('data', onData); stdin.setRawMode(false); };
    stdin.on('data', onData);
  });
}

const adminKey = process.env.ADMIN_API_KEY;
if (!adminKey || adminKey.length < 32) throw new Error('ADMIN_API_KEY is missing or too short in .env');
const baseUrl = (process.env.M4_API_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
let parsedBaseUrl: URL;
try { parsedBaseUrl = new URL(baseUrl); } catch { throw new Error('M4_API_URL must be a valid URL'); }
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
if (parsedBaseUrl.protocol !== 'https:' && !(parsedBaseUrl.protocol === 'http:' && localHosts.has(parsedBaseUrl.hostname))) throw new Error('M4_API_URL must use HTTPS outside localhost development');
const email = (await askLine('Operator email: ')).toLowerCase();
const tenantId = await askLine('Tenant UUID: ');
const roleInput = await askLine('Role [owner/admin/viewer] (default owner): ');
const role = roleInput || 'owner';
if (!['owner', 'admin', 'viewer'].includes(role)) throw new Error('Role must be owner, admin, or viewer');
const password = await askSecret('Initial password (12+ characters; hidden): ');
const confirmation = await askSecret('Confirm password (hidden): ');
if (password !== confirmation) throw new Error('Passwords do not match');
if (password.length < 12 || password.length > 256) throw new Error('Password must be 12–256 characters');

const response = await fetch(`${baseUrl}/v1/admin/operators`, {
  method: 'POST',
  headers: { authorization: `Bearer ${adminKey}`, 'content-type': 'application/json' },
  body: JSON.stringify({ email, tenant_id: tenantId, role, password }),
  signal: AbortSignal.timeout(15_000)
});
const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
if (!response.ok) throw new Error(`Operator bootstrap failed (${response.status}): ${String(payload.error || 'unknown_error')}`);
console.log(`Created operator ${email} with role ${role} for tenant ${tenantId}. Sign in at ${baseUrl}/operator.`);
