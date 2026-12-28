import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import {
  assertQuotationInput,
  quotationHeader,
  quotationSchema,
  quotationVersion,
} from "@/lib/quotations/build";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

/** Saves an edited quotation as a new version. It goes back to draft and needs approval again. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("quotations", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = parseBody(quotationSchema, await request.json(), "Dữ liệu báo giá không hợp lệ");

    const current = await prisma.quotation.findUnique({ where: { id } });
    if (!current || current.deletedAt) throw new ApiError(404, "Không tìm thấy báo giá.");
    const scopeError = assertSalesRecordScope(auth, current.salesStaffId, "báo giá");
    if (scopeError) return scopeError;
    if (d.businessLine !== current.businessLine) {
      throw new ApiError(400, "Không thể đổi mảng kinh doanh của báo giá đã tạo.");
    }
    await assertQuotationInput(auth, d, current.customerId);

    const versionNumber = await prisma.$transaction(async (tx) => {
      // Same lock as the conversion to a booking, so a price cannot change while it is converted.
      await tx.$executeRaw`SELECT id FROM quotations WHERE id = ${id}::uuid FOR UPDATE`;
      const locked = await tx.quotation.findUniqueOrThrow({
        where: { id },
        include: {
          booking: { select: { code: true } },
          versions: { orderBy: { versionNumber: "desc" }, take: 1 },
        },
      });
      if (locked.booking || locked.status === "CONFIRMED") {
        throw new ApiError(409, "Báo giá đã chuyển thành Booking, không thể sửa.");
      }
      const next = (locked.versions[0]?.versionNumber ?? 0) + 1;
      await tx.quotationVersion.create({ data: { quotationId: id, ...quotationVersion(d, next) } });
      await tx.quotation.update({
        where: { id },
        data: { ...quotationHeader(d), status: "DRAFT", approvedById: null },
      });
      return next;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Quotation",
      entityId: id,
      action: "NEW_VERSION",
      oldValues: { status: current.status },
      newValues: { code: current.code, versionNumber },
    });
    return NextResponse.json({ versionNumber }, { status: 201 });
  } catch (error) {
    return toErrorResponse(
      "[POST /api/quotations/:id/versions]",
      error,
      "Không thể lưu phiên bản báo giá."
    );
  }
}
