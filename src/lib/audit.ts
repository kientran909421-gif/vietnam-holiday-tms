import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";

interface AuditInput {
  actorUserId?: string;
  entityType: string;
  entityId: string;
  action: string;
  oldValues?: Prisma.InputJsonValue;
  newValues?: Prisma.InputJsonValue;
  ipAddress?: string;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: input.actorUserId,
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        oldValues: input.oldValues,
        newValues: input.newValues,
        ipAddress: input.ipAddress,
      },
    });
  } catch (err) {
    console.error("[AuditLog] Failed to record audit entry:", err);
  }
}
