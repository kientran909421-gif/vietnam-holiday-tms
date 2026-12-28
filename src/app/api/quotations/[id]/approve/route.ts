import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { toErrorResponse } from "@/lib/api-error";
import { isExpired } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const actionSchema = z.object({
  action: z.enum(["SUBMIT", "APPROVE", "REJECT", "SEND"]),
  reason: z.string().optional(),
});

/**
 * Role-gated Quotation workflow:
 * - SUBMIT / SEND: requires quotations:edit (Sales Staff / Mgr / Director)
 * - APPROVE / REJECT: requires quotations:approve (Sales Mgr / Director / Super Admin)
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Thao tác không hợp lệ." }, { status: 400 });
    }

    const { action, reason } = parsed.data;
    const needsApprove = action === "APPROVE" || action === "REJECT";
    const auth = await requireApiPermission(
      "quotations",
      needsApprove ? "approve" : "edit"
    );
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const quotation = await prisma.quotation.findUnique({ where: { id } });
    if (!quotation || quotation.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy báo giá." }, { status: 404 });
    }

    const scopeError = assertSalesRecordScope(auth, quotation.salesStaffId, "báo giá");
    if (scopeError) return scopeError;

    const allowedFromStatuses: Record<typeof action, string[]> = {
      SUBMIT: ["DRAFT", "REJECTED"],
      APPROVE: ["PENDING_APPROVAL"],
      REJECT: ["PENDING_APPROVAL"],
      SEND: ["APPROVED"],
    };

    if (!allowedFromStatuses[action].includes(quotation.status)) {
      return NextResponse.json(
        {
          error: `Không thể thực hiện thao tác ${action} khi báo giá đang ở trạng thái ${quotation.status}.`,
        },
        { status: 409 }
      );
    }

    const statusMap = {
      SUBMIT: "PENDING_APPROVAL",
      APPROVE: "APPROVED",
      REJECT: "REJECTED",
      SEND: "SENT",
    } as const;

    const nextStatus = statusMap[action];
    if (action !== "SUBMIT" && action !== "REJECT" && isExpired(quotation.validUntil)) {
      return NextResponse.json(
        { error: "Báo giá đã hết hạn hiệu lực. Vui lòng tạo phiên bản mới." },
        { status: 409 }
      );
    }
    // The status is part of the condition, so an edit or conversion made meanwhile wins.
    const { count } = await prisma.quotation.updateMany({
      where: { id, status: quotation.status, updatedAt: quotation.updatedAt },
      data: {
        status: nextStatus,
        ...(action === "APPROVE" && auth.session.employeeId
          ? { approvedById: auth.session.employeeId }
          : {}),
      },
    });

    if (count === 0) {
      return NextResponse.json(
        { error: "Báo giá vừa được người khác thay đổi. Vui lòng tải lại trang." },
        { status: 409 }
      );
    }

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Quotation",
      entityId: id,
      action: `QUOTATION_${action}`,
      oldValues: { status: quotation.status },
      newValues: { status: nextStatus, reason },
    });

    if (action === "SUBMIT") {
      await notify({
        roles: ["SALES_MGR", "DIRECTOR"],
        type: "QUOTATION_SUBMITTED",
        title: `Báo giá ${quotation.code} chờ duyệt`,
        message: quotation.title,
        entityType: "Quotation",
        entityId: id,
      });
    } else if (needsApprove) {
      await notify({
        employeeIds: [quotation.salesStaffId],
        type: "QUOTATION_REVIEWED",
        title: `Báo giá ${quotation.code}: ${action === "APPROVE" ? "đã duyệt" : "bị từ chối"}`,
        message: reason || quotation.title,
        severity: action === "APPROVE" ? "INFO" : "WARNING",
        entityType: "Quotation",
        entityId: id,
      });
    }

    return NextResponse.json({ success: true, status: nextStatus });
  } catch (error) {
    return toErrorResponse(
      "[POST /api/quotations/:id/approve]",
      error,
      "Không thể cập nhật trạng thái báo giá."
    );
  }
}
