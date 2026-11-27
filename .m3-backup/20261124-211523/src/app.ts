import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { Pool } from 'pg';
import { config } from './config.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerEventRoutes } from './routes/events.js';
import { registerEnforcementAdminRoutes } from './routes/enforcement-admin.js';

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

  app.get('/health/live', async () => ({ status: 'ok' }));
  app.get('/health/ready', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ready', database: 'connected', enforcement_mode: config.enforcementMode };
    } catch {
      return reply.code(503).send({ status: 'not_ready', database: 'unavailable' });
    }
  });

  await registerAdminRoutes(app, pool);
  await registerEventRoutes(app, pool);
  await registerEnforcementAdminRoutes(app, pool);

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'Unhandled request error');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'An internal error occurred' });
  });
  return app;
}
