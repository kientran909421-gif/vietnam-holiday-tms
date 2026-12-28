import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireFinanceApprover } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockBooking, openRefundRequest } from "@/lib/booking/service";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(3, "Vui lòng nhập lý do hoàn tiền"),
});

/** Opens a new refund request for a cancelled booking, for example after one was rejected. */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "approve");
  if (auth.error) return auth.error;

  try {
    requireFinanceApprover(auth);
    const { bookingId, reason } = parseBody(schema, await request.json());
    await prisma.$transaction(async (tx) => {
      const booking = await lockBooking(tx, bookingId);
      if (booking.status !== "CANCELLED") {
        throw new ApiError(409, "Chỉ tạo yêu cầu hoàn tiền cho Booking đã hủy.");
      }
      if (!(await openRefundRequest(tx, booking, reason))) {
        throw new ApiError(409, "Booking chưa thu tiền hoặc đã có yêu cầu hoàn tiền.");
      }
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Refund",
      entityId: bookingId,
      action: "REQUEST",
      newValues: { reason },
    });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST /api/finance/refunds]", error, "Không thể tạo yêu cầu hoàn tiền.");
  }
}
