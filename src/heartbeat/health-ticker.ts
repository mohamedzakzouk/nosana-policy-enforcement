import type { Pool } from 'pg';

export function startApiHealthTicker(pool: Pool, intervalMs: number): { stop(): void } {
  let stopped = false;
  let busy = false;
  const write = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      await pool.query(
        `INSERT INTO service_health(component,last_success_at,details)
         VALUES('api_process',NOW(),jsonb_build_object('pid',$1::int))
         ON CONFLICT(component) DO UPDATE SET last_success_at=NOW(),details=EXCLUDED.details`,
        [process.pid]
      );
    } catch (error) {
      console.error('API process health ticker could not write to PostgreSQL:', error instanceof Error ? error.message : String(error));
    } finally { busy = false; }
  };
  void write();
  const timer = setInterval(() => void write(), intervalMs);
  timer.unref();
  return { stop: () => { stopped = true; clearInterval(timer); } };
}
