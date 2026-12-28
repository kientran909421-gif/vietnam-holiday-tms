import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { employeeScope } from "@/lib/auth/scope-where";
import { createCustomerSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull, patchSchemaOf } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

const patchSchema = patchSchemaOf(createCustomerSchema)
  .extend({ assignedSalesId: z.string().uuid().optional() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("crm", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new ApiError(404, "Không tìm thấy khách hàng.");
    const scopeError = assertSalesRecordScope(auth, existing.assignedSalesId, "Khách hàng");
    if (scopeError) return scopeError;

    if (d.assignedSalesId && d.assignedSalesId !== existing.assignedSalesId) {
      const target = await prisma.employee.findFirst({
        where: { AND: [{ id: d.assignedSalesId, deletedAt: null }, employeeScope(auth)] },
      });
      if (!target) {
        throw new ApiError(403, "Chỉ chuyển được khách cho nhân viên trong phạm vi quản lý của bạn.");
      }
    }
    if (d.phone) d.phone = d.phone.trim();
    if (d.email) d.email = d.email.trim().toLowerCase();
    if (d.phone || d.email) {
      const duplicate = await prisma.customer.findFirst({
        where: {
          deletedAt: null,
          id: { not: id },
          OR: [
            ...(d.phone ? [{ phone: d.phone }] : []),
            ...(d.email ? [{ email: d.email }] : []),
          ],
        },
        select: { code: true },
      });
      if (duplicate) {
        throw new ApiError(409, `Số điện thoại hoặc email này đã có trong hồ sơ khách ${duplicate.code}.`);
      }
    }
    const customer = await prisma.customer.update({ where: { id }, data: d });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Customer",
      entityId: id,
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ customer });
  } catch (error) {
    return toErrorResponse("[PATCH /api/customers/:id]", error, "Không thể cập nhật khách hàng.");
  }
}
