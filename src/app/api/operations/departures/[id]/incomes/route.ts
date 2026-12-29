import { NextResponse } from "next/server";
import { z } from "zod";
import { GroupIncomeType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockOpenDeparture } from "@/lib/departures/costs";
import { assertCurrencyRate, currencyCodeSchema, parseBody, round2 } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  incomeType: z.nativeEnum(GroupIncomeType),
  description: z.string().trim().max(300).optional().nullable(),
  quantity: z.coerce.number().positive("Số lượng phải lớn hơn 0"),
  unitAmount: z.coerce.number().positive("Đơn giá phải lớn hơn 0"),
  currencyCode: currencyCodeSchema.default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  collectedByGuide: z.boolean(),
});

type Context = { params: Promise<{ id: string }> };

/** Money the group brings in besides the tour price: tips, head fees, visas. */
export async function POST(request: Request, context: Context) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = parseBody(schema, await request.json());
    assertCurrencyRate(d.currencyCode, d.exchangeRate);
    const income = await prisma.$transaction(async (tx) => {
      await lockOpenDeparture(tx, auth, id);
      return tx.groupIncome.create({
        data: {
          ...d,
          description: d.description || null,
          departureId: id,
          vndAmount: round2(d.quantity * d.unitAmount * d.exchangeRate),
        },
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "GroupIncome",
      entityId: income.id,
      action: "CREATE",
      newValues: { departureId: id, incomeType: d.incomeType, vndAmount: Number(income.vndAmount) },
    });
    return NextResponse.json({ income }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST departures/:id/incomes]", error, "Không thể lưu khoản thu.");
  }
}

export async function DELETE(request: Request, context: Context) {
  const auth = await requireApiPermission("finance", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const incomeId = parseBody(z.string().uuid(), new URL(request.url).searchParams.get("incomeId"));
    const income = await prisma.$transaction(async (tx) => {
      await lockOpenDeparture(tx, auth, id);
      const found = await tx.groupIncome.findFirst({ where: { id: incomeId, departureId: id } });
      if (!found) throw new ApiError(404, "Không tìm thấy khoản thu.");
      return tx.groupIncome.delete({ where: { id: incomeId } });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "GroupIncome",
      entityId: incomeId,
      action: "DELETE",
      oldValues: { incomeType: income.incomeType, vndAmount: Number(income.vndAmount) },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE departures/:id/incomes]", error, "Không thể xóa khoản thu.");
  }
}
