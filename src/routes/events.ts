import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { authenticateProducer } from '../auth/authenticate.js';
import { IngestEventSchema } from '../events/schema.js';
import { ingestEvent } from '../services/ingestion-service.js';

export async function registerEventRoutes(app: FastifyInstance, pool: Pool): Promise<void> {
  app.post('/v1/events', async (request, reply) => {
    const producer = await authenticateProducer(pool, request.headers.authorization);
    if (!producer) return reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Invalid or revoked producer credential' });

    const parsed = IngestEventSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });

    try {
      const result = await ingestEvent(pool, producer, parsed.data);
      if (result.duplicate) return reply.code(200).send({ status: 'duplicate', evaluated: false });
      return reply.code(202).send({
        status: 'accepted',
        event_row_id: result.event_row_id,
        enforcement_mode: 'dry_run',
        decisions: result.decisions ?? []
      });
    } catch (error) {
      const appError = error as { statusCode?: number; code?: string; message?: string };
      if (appError.code === 'EVENT_ID_REUSE') {
        return reply.code(409).send({ error: appError.code, message: appError.message });
      }
      if (appError.code === 'PRODUCER_AGENT_MISMATCH') {
        return reply.code(403).send({ error: appError.code, message: appError.message });
      }
      if (appError.code === 'WORKLOAD_NOT_REGISTERED') {
        return reply.code(409).send({ error: appError.code, message: appError.message });
      }
      if (appError.message?.startsWith('TRANSACTION_IDENTITY_CONFLICT')) {
        return reply.code(409).send({ error: 'TRANSACTION_IDENTITY_CONFLICT', message: appError.message });
      }
      throw error;
    }
  });
}
