import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory, ServiceOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { generateCode } from "@/lib/code-generator";
import { canSeeSupplierCosts, departureScope } from "@/lib/auth/scope-where";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { consumeBudget, dropPlannedCosts, lockDeparture } from "@/lib/operations/budget";
import {
  assertCurrencyRate,
  currencyCodeSchema,
  dateOnlySchema,
  parseBody,
  round2,
  toDate,
} from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const createOrderSchema = z.object({
  departureId: z.string().uuid(),
  supplierId: z.string().uuid(),
  serviceCategory: z.nativeEnum(ExpenseCategory),
  bookingId: z.string().uuid().optional().nullable(),
  serviceDateFrom: dateOnlySchema,
  serviceDateTo: dateOnlySchema,
  quantity: z.coerce.number().positive().default(1),
  unitCostOriginal: z.coerce.number().min(0),
  currencyCode: currencyCodeSchema.default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  cancellationDeadline: dateOnlySchema.optional().nullable(),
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
    const showCost = canSeeSupplierCosts(auth);
    const orders = await prisma.serviceOrder.findMany({
      where: { departure: { AND: [{ deletedAt: null }, departureScope(auth)] } },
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
        plannedCostVnd: showCost,
        unitCostOriginal: showCost,
        currencyCode: showCost,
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
    const d = parseBody(createOrderSchema, await request.json(), "Dữ liệu đặt dịch vụ không hợp lệ");
    assertCurrencyRate(d.currencyCode, d.exchangeRate);
    const from = toDate(d.serviceDateFrom);
    const to = toDate(d.serviceDateTo);
    if (to < from) throw new ApiError(400, "Ngày kết thúc dịch vụ không được trước ngày bắt đầu.");
    const originalAmount = round2(d.quantity * d.unitCostOriginal);
    const plannedCostVnd = round2(d.quantity * d.unitCostOriginal * d.exchangeRate);

    const result = await prisma.$transaction(async (tx) => {
      const departure = await lockDeparture(tx, d.departureId);
      if (!departure || departure.deletedAt) {
        throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
      }
      const scopeError = assertDepartureOpsScope(auth, departure.opsStaffId);
      if (scopeError) return { response: scopeError };
      if (departure.isLocked || departure.status === "CANCELLED") {
        throw new ApiError(409, "Chuyến tour đã hủy hoặc đã chốt sổ, không thể đặt thêm dịch vụ.");
      }
      const supplier = await tx.supplier.findUnique({ where: { id: d.supplierId } });
      if (!supplier || supplier.deletedAt || !supplier.isActive) {
        throw new ApiError(400, "Nhà cung cấp không tồn tại hoặc đã ngừng hợp tác.");
      }
      if (d.bookingId) {
        const booking = await tx.booking.findFirst({
          where: {
            id: d.bookingId,
            departureId: departure.id,
            deletedAt: null,
            status: { notIn: ["CANCELLED", "REFUNDED"] },
          },
        });
        if (!booking) throw new ApiError(400, "Booking không thuộc chuyến này hoặc đã hủy.");
      }

      const order = await tx.serviceOrder.create({
        data: {
          code: generateCode("SO"),
          departureId: departure.id,
          bookingId: d.bookingId || null,
          supplierId: supplier.id,
          serviceCategory: d.serviceCategory,
          serviceDateFrom: from,
          serviceDateTo: to,
          quantity: d.quantity,
          unitCostOriginal: d.unitCostOriginal,
          currencyCode: d.currencyCode,
          exchangeRate: d.exchangeRate,
          plannedCostVnd,
          cancellationDeadline: d.cancellationDeadline ? toDate(d.cancellationDeadline) : null,
          status: "REQUESTED",
          notes: d.notes || null,
        },
      });
      await tx.expense.create({
        data: {
          voucherNo: generateCode("EXP"),
          departureId: departure.id,
          serviceOrderId: order.id,
          supplierId: supplier.id,
          budgetReplacedVnd: await consumeBudget(tx, departure.id, d.serviceCategory, plannedCostVnd),
          category: d.serviceCategory,
          expenseStage: "PLANNED",
          currencyCode: d.currencyCode,
          originalAmount,
          exchangeRate: d.exchangeRate,
          vndAmount: plannedCostVnd,
          incurredDate: from,
          notes: `Dự toán từ đơn đặt dịch vụ ${order.code}`,
        },
      });
      return { order };
    });
    if (result.response) return result.response;
    const { order } = result;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "ServiceOrder",
      entityId: order.id,
      action: "CREATE",
      newValues: { code: order.code, plannedCostVnd },
    });
    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    return toErrorResponse(
      "[POST /api/service-orders]",
      error,
      "Không thể đặt dịch vụ nhà cung cấp."
    );
  }
}

const ORDER_TRANSITIONS: Record<ServiceOrderStatus, ServiceOrderStatus[]> = {
  DRAFT: ["REQUESTED", "CANCELLED"],
  REQUESTED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

/** Cancelling an order removes its unpaid planned cost and gives the quotation budget back. */
export async function PATCH(request: Request) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const d = parseBody(patchOrderSchema, await request.json());

    const result = await prisma.$transaction(async (tx) => {
      const found = await tx.serviceOrder.findUnique({
        where: { id: d.id },
        select: { departureId: true },
      });
      const departure = found && (await lockDeparture(tx, found.departureId));
      if (!departure || departure.deletedAt) {
        throw new ApiError(404, "Không tìm thấy đơn đặt dịch vụ.");
      }
      const scopeError = assertDepartureOpsScope(auth, departure.opsStaffId);
      if (scopeError) return { response: scopeError };
      if (departure.isLocked) {
        throw new ApiError(409, "Chuyến tour đã chốt sổ quyết toán, không thể cập nhật đơn dịch vụ.");
      }

      const existing = await tx.serviceOrder.findUniqueOrThrow({ where: { id: d.id } });
      if (existing.status !== d.status && !ORDER_TRANSITIONS[existing.status].includes(d.status)) {
        throw new ApiError(409, `Không thể chuyển đơn dịch vụ từ '${existing.status}' sang '${d.status}'.`);
      }
      const order = await tx.serviceOrder.update({
        where: { id: d.id },
        data: {
          status: d.status,
          ...(d.confirmationCode !== undefined ? { confirmationCode: d.confirmationCode } : {}),
        },
      });
      if (d.status === "CANCELLED" && existing.status !== "CANCELLED") {
        await dropPlannedCosts(
          tx,
          departure.id,
          { serviceOrderId: d.id },
          departure.status !== "CANCELLED"
        );
      }
      return { existing, order };
    });
    if (result.response) return result.response;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "ServiceOrder",
      entityId: d.id,
      action: "UPDATE_STATUS",
      oldValues: { status: result.existing.status },
      newValues: { status: result.order.status },
    });
    return NextResponse.json({ order: result.order });
  } catch (error) {
    return toErrorResponse("[PATCH /api/service-orders]", error, "Không thể cập nhật đơn dịch vụ.");
  }
}
