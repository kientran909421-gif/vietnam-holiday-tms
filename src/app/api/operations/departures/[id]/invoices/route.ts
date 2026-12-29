import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockOpenDeparture } from "@/lib/departures/costs";
import { dateOnlySchema, parseBody, round2, toDate } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  serviceOrderId: z.string().uuid().optional().nullable(),
  category: z.nativeEnum(ExpenseCategory),
  description: z.string().trim().min(2, "Vui lòng nhập nội dung hóa đơn").max(300),
  sellerName: z.string().trim().min(2, "Vui lòng nhập tên đơn vị bán").max(300),
  sellerTaxCode: z
    .string()
    .trim()
    .regex(/^(\d{10}|\d{12}|\d{10}-?\d{3})$/, "Mã số thuế không đúng số chữ số")
    .or(z.literal(""))
    .optional()
    .nullable(),
  invoiceNo: z.string().trim().min(1, "Vui lòng nhập số hóa đơn").max(50),
  invoiceDate: dateOnlySchema,
  netAmountVnd: z.coerce.number().positive("Tiền trước thuế phải lớn hơn 0"),
  vatAmountVnd: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(500).optional().nullable(),
});

type Context = { params: Promise<{ id: string }> };

/** Input VAT invoice of a supplier. The total is always the sum, never typed. */
export async function POST(request: Request, context: Context) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = parseBody(schema, await request.json());
    const invoice = await prisma.$transaction(async (tx) => {
      await lockOpenDeparture(tx, auth, id);
      if (d.serviceOrderId) {
        const order = await tx.serviceOrder.count({ where: { id: d.serviceOrderId, departureId: id } });
        if (order === 0) throw new ApiError(400, "Đơn dịch vụ không thuộc chuyến này.");
      }
      const same = await tx.supplierInvoice.findFirst({
        where: {
          invoiceNo: d.invoiceNo,
          invoiceDate: toDate(d.invoiceDate),
          sellerName: { equals: d.sellerName, mode: "insensitive" },
        },
        select: { departure: { select: { code: true } } },
      });
      if (same) throw new ApiError(409, `Hóa đơn này đã nhập ở đoàn ${same.departure.code}.`);
      return tx.supplierInvoice.create({
        data: {
          ...d,
          departureId: id,
          serviceOrderId: d.serviceOrderId || null,
          sellerTaxCode: d.sellerTaxCode || null,
          notes: d.notes || null,
          invoiceDate: toDate(d.invoiceDate),
          totalVnd: round2(d.netAmountVnd + d.vatAmountVnd),
        },
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "SupplierInvoice",
      entityId: invoice.id,
      action: "CREATE",
      newValues: { departureId: id, invoiceNo: d.invoiceNo, totalVnd: Number(invoice.totalVnd) },
    });
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST departures/:id/invoices]", error, "Không thể lưu hóa đơn.");
  }
}

export async function DELETE(request: Request, context: Context) {
  const auth = await requireApiPermission("finance", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const invoiceId = parseBody(z.string().uuid(), new URL(request.url).searchParams.get("invoiceId"));
    const invoice = await prisma.$transaction(async (tx) => {
      await lockOpenDeparture(tx, auth, id);
      const found = await tx.supplierInvoice.findFirst({ where: { id: invoiceId, departureId: id } });
      if (!found) throw new ApiError(404, "Không tìm thấy hóa đơn.");
      return tx.supplierInvoice.delete({ where: { id: invoiceId } });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "SupplierInvoice",
      entityId: invoiceId,
      action: "DELETE",
      oldValues: { invoiceNo: invoice.invoiceNo, totalVnd: Number(invoice.totalVnd) },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE departures/:id/invoices]", error, "Không thể xóa hóa đơn.");
  }
}
