import { NextResponse } from "next/server";
import { z } from "zod";
import { VehicleStatus } from "@prisma/client";
import { createVehicleSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull, patchSchemaOf } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

const patchSchema = patchSchemaOf(createVehicleSchema
  .omit({ plateNumber: true }))
  .extend({ status: z.nativeEnum(VehicleStatus).optional() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("vehicles", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const existing = await prisma.vehicle.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new ApiError(404, "Không tìm thấy phương tiện.");
    const vehicle = await prisma.vehicle.update({ where: { id }, data: d });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Vehicle",
      entityId: id,
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ vehicle });
  } catch (error) {
    return toErrorResponse("[PATCH /api/vehicles/:id]", error, "Không thể cập nhật phương tiện.");
  }
}
