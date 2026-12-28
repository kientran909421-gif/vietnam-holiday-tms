import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireCashier } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockDeparture } from "@/lib/operations/budget";
import { generateCode } from "@/lib/code-generator";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  departureId: z.string().uuid("Vui lòng chọn chuyến khởi hành"),
  guideId: z.string().uuid("Vui lòng chọn hướng dẫn viên"),
  issuedAmountVnd: z.coerce.number().positive("Số tiền tạm ứng phải lớn hơn 0"),
  notes: z.string().optional().nullable(),
});

/** Cash advance given to a guide assigned to the departure. */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    requireCashier(auth);
    const d = parseBody(schema, await request.json());
    const advance = await prisma.$transaction(async (tx) => {
      const departure = await lockDeparture(tx, d.departureId);
      if (!departure || departure.deletedAt) throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
      if (departure.isLocked || departure.status === "CANCELLED") {
        throw new ApiError(409, "Chuyến tour đã hủy hoặc đã chốt sổ, không thể tạm ứng.");
      }
      const assigned = await tx.guideAssignment.count({
        where: {
          departureId: d.departureId,
          guideId: d.guideId,
          status: { notIn: ["CANCELLED", "REPLACED"] },
        },
      });
      if (assigned === 0) throw new ApiError(400, "Hướng dẫn viên chưa được phân công cho chuyến này.");
      return tx.tourAdvance.create({
        data: {
          code: generateCode("TU"),
          departureId: d.departureId,
          guideId: d.guideId,
          issuedAmountVnd: d.issuedAmountVnd,
          notes: d.notes || null,
        },
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "TourAdvance",
      entityId: advance.id,
      action: "ISSUE",
      newValues: { code: advance.code, issuedAmountVnd: d.issuedAmountVnd },
    });
    return NextResponse.json({ advance }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST /api/finance/advances]", error, "Không thể ghi nhận tạm ứng.");
  }
}
