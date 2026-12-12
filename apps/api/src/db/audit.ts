import { randomUUID } from 'node:crypto';
import type { DbClient } from './client.js';
import { auditEvents } from './schema.js';

type DbExecutor = DbClient['db'] | Parameters<Parameters<DbClient['db']['transaction']>[0]>[0];

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'tokenHash',
  'sessionId',
  'idHash',
  'csrfToken',
]);

function sanitizeAuditPayload(
  payload: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!payload) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (!SENSITIVE_KEYS.has(key)) {
      clean[key] = val;
    }
  }
  return clean;
}

export async function writeAuditEvent(
  executor: DbExecutor,
  params: {
    businessId: string;
    actorId: string | null;
    entityType: string;
    entityId: string;
    action: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    reason?: string | null;
    occurredAt?: Date;
  },
): Promise<void> {
  await executor.insert(auditEvents).values({
    id: randomUUID(),
    businessId: params.businessId,
    actorId: params.actorId,
    entityType: params.entityType,
    entityId: params.entityId,
    action: params.action,
    beforeJson: sanitizeAuditPayload(params.before),
    afterJson: sanitizeAuditPayload(params.after),
    reason: params.reason ?? null,
    occurredAt: params.occurredAt ?? new Date(),
  });
}
