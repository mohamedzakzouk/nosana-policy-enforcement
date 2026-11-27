import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { Pool } from 'pg';
import { config } from './config.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerEventRoutes } from './routes/events.js';
import { registerEnforcementAdminRoutes } from './routes/enforcement-admin.js';
import { registerM3AdminRoutes } from './routes/m3-admin.js';
import { registerOperatorUiRoutes } from './routes/operator-ui.js';

export async function buildApp(pool: Pool) {
  const app = Fastify({
    logger: { level: config.logLevel, redact: ['req.headers.authorization', 'req.headers.x-api-key'] },
    bodyLimit: 32 * 1024,
    requestTimeout: 15_000
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
    keyGenerator: (request) => {
      const authorization = request.headers.authorization;
      if (authorization?.startsWith('Bearer ')) {
        const tokenId = authorization.slice(7).split('.')[0];
        if (tokenId && tokenId.length < 80) return `credential:${tokenId}`;
      }
      return `ip:${request.ip}`;
    }
  });

  // Operator session and tenant data must never be served from a shared/browser cache.
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/v1/ui/')) {
      reply.header('Cache-Control', 'no-store');
      reply.header('Pragma', 'no-cache');
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Referrer-Policy', 'no-referrer');
    }
    return payload;
  });

  app.get('/health/live', async () => ({ status: 'ok' }));
  app.get('/health/ready', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return {
        status: 'ready',
        database: 'connected',
        enforcement_mode: config.enforcementMode,
        heartbeat_monitor: config.m3.heartbeatMonitorEnabled,
        deployment_enforcement: config.m3.deploymentEnabled,
        credential_revocation: config.m3.credentialRevocationEnabled,
        operator_ui: 'available'
      };
    } catch {
      return reply.code(503).send({ status: 'not_ready', database: 'unavailable' });
    }
  });

  await registerAdminRoutes(app, pool);
  await registerEventRoutes(app, pool);
  await registerEnforcementAdminRoutes(app, pool);
  await registerM3AdminRoutes(app, pool);
  await registerOperatorUiRoutes(app, pool);

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'Unhandled request error');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'An internal error occurred' });
  });
  return app;
}
