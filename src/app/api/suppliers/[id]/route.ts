import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupplierSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull, patchSchemaOf } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

const patchSchema = patchSchemaOf(createSupplierSchema).extend({ isActive: z.boolean().optional() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("suppliers", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new ApiError(404, "Không tìm thấy nhà cung cấp.");
    const supplier = await prisma.supplier.update({ where: { id }, data: d, omit: { bankInfo: true } });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Supplier",
      entityId: id,
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ supplier });
  } catch (error) {
    return toErrorResponse("[PATCH /api/suppliers/:id]", error, "Không thể cập nhật nhà cung cấp.");
  }
}
