import type { NotificationSeverity, RoleCode } from "@prisma/client";
import { prisma } from "@/lib/prisma";

interface NotifyInput {
  userIds?: Array<string | null | undefined>;
  employeeIds?: Array<string | null | undefined>;
  roles?: RoleCode[];
  type: string;
  title: string;
  message: string;
  severity?: NotificationSeverity;
  entityType?: string;
  entityId?: string;
}

/** In-app notification. A failure here never undoes the business action. */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    const ids = <T>(list?: Array<T | null | undefined>) => (list ?? []).filter((v): v is T => Boolean(v));
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          { id: { in: ids(input.userIds) } },
          { employee: { id: { in: ids(input.employeeIds) } } },
          { role: { code: { in: input.roles ?? [] } } },
        ],
      },
      select: { id: true },
    });
    if (users.length === 0) return;
    await prisma.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        type: input.type,
        severity: input.severity ?? "INFO",
        title: input.title,
        message: input.message,
        entityType: input.entityType,
        entityId: input.entityId,
      })),
    });
  } catch (error) {
    console.error("[notify]", error);
  }
}
