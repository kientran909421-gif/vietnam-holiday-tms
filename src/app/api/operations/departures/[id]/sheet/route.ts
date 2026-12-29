import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { toErrorResponse } from "@/lib/api-error";
import { lockOpenDeparture } from "@/lib/departures/costs";
import { scheduleDaySchema } from "@/lib/departures/schedule";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  days: z.array(scheduleDaySchema).max(60).optional(),
  generalNotes: z.string().max(10000).optional(),
});

/** Saves the day by day program of the group and the instructions to the guide. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = parseBody(schema, await request.json());
    const data = {
      ...(d.days ? { dailyScheduleSnapshot: d.days } : {}),
      ...(d.generalNotes !== undefined ? { generalNotes: d.generalNotes } : {}),
    };
    const sheet = await prisma.$transaction(async (tx) => {
      await lockOpenDeparture(tx, auth, id);
      return tx.operationSheet.upsert({
        where: { departureId: id },
        create: { departureId: id, ...data },
        update: data,
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "OperationSheet",
      entityId: sheet.id,
      action: "UPDATE",
      newValues: { departureId: id, days: d.days?.length ?? null },
    });
    return NextResponse.json({ sheet });
  } catch (error) {
    return toErrorResponse("[PATCH departures/:id/sheet]", error, "Không thể lưu chương trình đoàn.");
  }
}
