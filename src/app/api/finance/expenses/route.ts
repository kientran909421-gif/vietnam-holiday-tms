import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory, ExpenseStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { generateCode, withUniqueCodeRetry } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createExpenseSchema = z.object({
  departureId: z.string().uuid(),
  supplierId: z.string().uuid().optional().nullable(),
  category: z.nativeEnum(ExpenseCategory),
  expenseStage: z.nativeEnum(ExpenseStage).default("ACTUAL"),
  currencyCode: z.string().length(3).default("VND"),
  originalAmount: z.coerce.number().positive(),
  exchangeRate: z.coerce.number().positive().default(1),
  incurredDate: z.string().min(8),
  notes: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu chi phí không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const departure = await prisma.departure.findUnique({ where: { id: d.departureId } });
    if (!departure || departure.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy chuyến khởi hành." }, { status: 404 });
    }

    if (auth.scope !== "ALL") {
      const scopeError = assertDepartureOpsScope(auth, departure.opsStaffId);
      if (scopeError) return scopeError;
    }

    if (departure.isLocked) {
      return NextResponse.json(
        { error: "Chuyến tour đã khóa sổ quyết toán. Không thể nhập thêm chi phí." },
        { status: 409 }
      );
    }

    const vndAmount = Number((d.originalAmount * d.exchangeRate).toFixed(2));

    const expense = await withUniqueCodeRetry(
      () =>
        prisma.$transaction(async (tx) => {
          const created = await tx.expense.create({
            data: {
              voucherNo: generateCode("PC"),
              departureId: d.departureId,
              supplierId: d.supplierId || null,
              category: d.category,
              expenseStage: d.expenseStage,
              currencyCode: d.currencyCode,
              originalAmount: d.originalAmount,
              exchangeRate: d.exchangeRate,
              vndAmount,
              incurredDate: new Date(d.incurredDate),
              notes: d.notes || null,
            },
          });

          if (d.expenseStage === "ACTUAL" && d.supplierId) {
            await tx.supplierPayable.create({
              data: {
                expenseId: created.id,
                supplierId: d.supplierId,
                departureId: d.departureId,
                currencyCode: d.currencyCode,
                totalPayableOriginal: d.originalAmount,
                paidOriginal: 0,
                outstandingOriginal: d.originalAmount,
                outstandingVnd: vndAmount,
                dueDate: departure.returnDate,
                status: "OPEN",
              },
            });
          }

          return created;
        }),
      { targetField: "voucher_no" }
    );

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Expense",
      entityId: expense.id,
      action: "CREATE",
      newValues: { voucherNo: expense.voucherNo, stage: d.expenseStage, vndAmount },
    });

    return NextResponse.json({ expense }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/finance/expenses]", error);
    return NextResponse.json({ error: "Không thể ghi nhận chi phí." }, { status: 500 });
  }
}
