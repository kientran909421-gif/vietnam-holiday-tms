import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory, Prisma, ServiceOrderStatus } from "@prisma/client";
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

/**
 * GET /api/service-orders — Scoped by DataScope (BUG-02 IDOR protection on read)
 */
export async function GET() {
  const auth = await requireApiPermission("operations", "view");
  if (auth.error) return auth.error;

  try {
    const isGuide = auth.session.role === "GUIDE";
    const departureWhere: Prisma.DepartureWhereInput = {
      deletedAt: null,
      ...(isGuide
        ? {
            guideAssignments: {
              some: {
                guideId: auth.session.guideId ?? "00000000-0000-0000-0000-000000000000",
                status: { notIn: ["CANCELLED", "REPLACED"] },
              },
            },
          }
        : auth.scope === "ASSIGNED"
        ? { opsStaffId: auth.session.employeeId ?? "00000000-0000-0000-0000-000000000000" }
        : auth.scope === "DEPARTMENT"
        ? {
            opsStaffId: {
              in:
                auth.departmentEmployeeIds.length > 0
                  ? auth.departmentEmployeeIds
                  : ["00000000-0000-0000-0000-000000000000"],
            },
          }
        : {}),
    };

    const orders = await prisma.serviceOrder.findMany({
      where: { departure: departureWhere },
      select: {
        id: true,
        code: true,
        departureId: true,
        serviceCategory: true,
        serviceDateFrom: true,
        serviceDateTo: true,
        quantity: true,
        status: true,
        confirmationCode: true,
        cancellationDeadline: true,
        plannedCostVnd: !isGuide,
        unitCostOriginal: !isGuide,
        currencyCode: !isGuide,
        supplier: { select: { id: true, name: true, supplierType: true } },
        departure: { select: { id: true, code: true, isLocked: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    });

    return NextResponse.json({ serviceOrders: orders });
  } catch (error) {
    console.error("[GET /api/service-orders]", error);
    return NextResponse.json({ error: "Không thể tải danh sách đơn dịch vụ." }, { status: 500 });
  }
}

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
    if (departure.isLocked) {
      return NextResponse.json(
        { error: "Chuyến tour đã chốt sổ quyết toán, không thể đặt thêm dịch vụ." },
        { status: 409 }
      );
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

      // BUG-07: Supersede ONLY generic quotation-budget PLANNED expenses (serviceOrderId: null, UNPAID)
      // regardless of supplierId, without touching ACTUAL or other ServiceOrders' expenses.
      await tx.expense.deleteMany({
        where: {
          departureId: d.departureId,
          category: d.serviceCategory,
          expenseStage: "PLANNED",
          paymentStatus: "UNPAID",
          serviceOrderId: null,
          notes: { startsWith: "[Dự toán từ" },
        },
      });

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

/**
 * PATCH /api/service-orders — Resolves BUG-02 (IDOR & GUIDE block) and BUG-06 (Cancelled ServiceOrder cleans PLANNED Expense)
 */
export async function PATCH(request: Request) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = patchOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    const existing = await prisma.serviceOrder.findUnique({
      where: { id: parsed.data.id },
      include: {
        departure: { select: { id: true, opsStaffId: true, isLocked: true, deletedAt: true } },
      },
    });

    if (!existing || existing.departure.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy đơn đặt dịch vụ." }, { status: 404 });
    }

    // BUG-02: Enforce DataScope & block GUIDE
    const scopeError = assertDepartureOpsScope(auth, existing.departure.opsStaffId);
    if (scopeError) return scopeError;

    if (existing.departure.isLocked) {
      return NextResponse.json(
        { error: "Chuyến tour đã chốt sổ quyết toán, không thể cập nhật đơn dịch vụ." },
        { status: 409 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const order = await tx.serviceOrder.update({
        where: { id: existing.id },
        data: {
          status: parsed.data.status,
          ...(parsed.data.confirmationCode !== undefined
            ? { confirmationCode: parsed.data.confirmationCode }
            : {}),
        },
      });

      // BUG-06: When ServiceOrder is CANCELLED, remove ONLY its linked UNPAID PLANNED Expense
      // Never touch ACTUAL expenses, paid expenses, or other service orders.
      if (parsed.data.status === "CANCELLED") {
        await tx.expense.deleteMany({
          where: {
            serviceOrderId: existing.id,
            expenseStage: "PLANNED",
            paymentStatus: "UNPAID",
          },
        });
      }

      return order;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "ServiceOrder",
      entityId: updated.id,
      action: "UPDATE_STATUS",
      oldValues: { status: existing.status },
      newValues: { status: updated.status },
    });

    return NextResponse.json({ order: updated });
  } catch (error) {
    console.error("[PATCH /api/service-orders]", error);
    return NextResponse.json({ error: "Không thể cập nhật đơn dịch vụ." }, { status: 500 });
  }
}
