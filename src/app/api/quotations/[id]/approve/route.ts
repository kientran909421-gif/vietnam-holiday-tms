import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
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
    const updated = await prisma.quotation.update({
      where: { id },
      data: {
        status: nextStatus,
        ...(action === "APPROVE" && auth.session.employeeId
          ? { approvedById: auth.session.employeeId }
          : {}),
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Quotation",
      entityId: id,
      action: `QUOTATION_${action}`,
      oldValues: { status: quotation.status },
      newValues: { status: nextStatus, reason },
    });

    return NextResponse.json({ quotation: updated });
  } catch (error) {
    console.error("[POST /api/quotations/:id/approve]", error);
    return NextResponse.json({ error: "Không thể cập nhật trạng thái báo giá." }, { status: 500 });
  }
}
