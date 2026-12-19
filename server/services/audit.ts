import { db } from '../../src/db/index.ts';
import { auditLogs } from '../../src/db/schema.ts';

export async function recordAuditLog(params: {
  workspaceId: string;
  actorId: string | null;
  eventType: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    // Strip any accidental secret/resume fields before persisting
    const safeMetadata: Record<string, unknown> = {};
    if (params.metadata) {
      for (const [key, value] of Object.entries(params.metadata)) {
        const lower = key.toLowerCase();
        if (
          lower.includes('password') ||
          lower.includes('secret') ||
          lower.includes('token') ||
          lower.includes('extractedtext') ||
          lower.includes('resumetext') ||
          lower.includes('apikey')
        ) {
          continue;
        }
        safeMetadata[key] = value;
      }
    }

    await db.insert(auditLogs).values({
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      eventType: params.eventType,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      metadata: safeMetadata,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}
