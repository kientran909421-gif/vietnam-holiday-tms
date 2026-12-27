import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory, ServiceOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createOrderSchema = z.object({
  departureId: z.string().uuid(),
  supplierId: z.string().uuid(),
  serviceCategory: z.nativeEnum(ExpenseCategory),
  serviceDateFrom: z.string().min(8),
  serviceDateTo: z.string().min(8),
  quantity: z.coerce.number().positive().default(1),
  unitCostOriginal: z.coerce.number().min(0),
  currencyCode: z.string().length(3).default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  cancellationDeadline: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

const patchOrderSchema = z.object({
  id: z.string().uuid(),
  status: z.nativeEnum(ServiceOrderStatus),
  confirmationCode: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  const auth = await requireApiPermission("operations", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu đặt dịch vụ không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const departure = await prisma.departure.findUnique({ where: { id: d.departureId } });
    if (!departure || departure.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy chuyến khởi hành." }, { status: 404 });
    }
    const scopeError = assertDepartureOpsScope(auth, departure.opsStaffId);
    if (scopeError) return scopeError;

    const plannedCostVnd = Number(
      (d.quantity * d.unitCostOriginal * d.exchangeRate).toFixed(2)
    );

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.serviceOrder.create({
        data: {
          code: generateCode("SO"),
          departureId: d.departureId,
          supplierId: d.supplierId,
          serviceCategory: d.serviceCategory,
          serviceDateFrom: new Date(d.serviceDateFrom),
          serviceDateTo: new Date(d.serviceDateTo),
          quantity: d.quantity,
          unitCostOriginal: d.unitCostOriginal,
          currencyCode: d.currencyCode,
          exchangeRate: d.exchangeRate,
          plannedCostVnd,
          cancellationDeadline: d.cancellationDeadline
            ? new Date(d.cancellationDeadline)
            : null,
          status: "REQUESTED",
          notes: d.notes || null,
        },
      });

      // P0-3: Supersede generic quotation-budget PLANNED expense for this category to prevent double-counting
      await tx.expense.deleteMany({
        where: {
          departureId: d.departureId,
          category: d.serviceCategory,
          expenseStage: "PLANNED",
          supplierId: null,
          serviceOrderId: null,
        },
      });

      // Auto-record Planned Expense (Rule #19)
      await tx.expense.create({
        data: {
          voucherNo: generateCode("EXP"),
          departureId: d.departureId,
          serviceOrderId: created.id,
          supplierId: d.supplierId,
          category: d.serviceCategory,
          expenseStage: "PLANNED",
          currencyCode: d.currencyCode,
          originalAmount: Number((d.quantity * d.unitCostOriginal).toFixed(2)),
          exchangeRate: d.exchangeRate,
          vndAmount: plannedCostVnd,
          incurredDate: new Date(d.serviceDateFrom),
          notes: `Dự toán từ đơn đặt dịch vụ ${created.code}`,
        },
      });

      return created;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "ServiceOrder",
      entityId: order.id,
      action: "CREATE",
      newValues: { code: order.code, plannedCostVnd },
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/service-orders]", error);
    return NextResponse.json({ error: "Không thể đặt dịch vụ nhà cung cấp." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = patchOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    const updated = await prisma.serviceOrder.update({
      where: { id: parsed.data.id },
      data: {
        status: parsed.data.status,
        ...(parsed.data.confirmationCode !== undefined
          ? { confirmationCode: parsed.data.confirmationCode }
          : {}),
      },
    });

    return NextResponse.json({ order: updated });
  } catch (error) {
    console.error("[PATCH /api/service-orders]", error);
    return NextResponse.json({ error: "Không thể cập nhật đơn dịch vụ." }, { status: 500 });
  }
}
