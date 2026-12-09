import { Prisma, type Role } from '@prisma/client';

export interface AuditInput {
  actorId?: string | null;
  actorRole?: Role | null;
  actorName: string;
  module: string;
  action: string;
  summary: string;
  oldValue?: string;
  newValue?: string;
  ipAddress?: string;
  userAgent?: string;
  sessionId?: string;
}

export async function writeAuditLog(
  tx: Prisma.TransactionClient,
  entry: AuditInput
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId ?? undefined,
      actorRole: entry.actorRole ?? null,
      actorName: entry.actorName,
      module: entry.module,
      action: entry.action,
      summary: entry.summary,
      oldValue: entry.oldValue,
      newValue: entry.newValue,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      sessionId: entry.sessionId,
    },
  });
}

