import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireFinanceApprover } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { currencyCodeSchema, parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  fromCurrency: currencyCodeSchema,
  buyRate: z.coerce.number().positive("Tỷ giá mua phải lớn hơn 0"),
  sellRate: z.coerce.number().positive("Tỷ giá bán phải lớn hơn 0"),
});

/** Adds a new rate. Older rates stay, and documents keep the rate frozen on them. */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "edit");
  if (auth.error) return auth.error;

  try {
    requireFinanceApprover(auth);
    const d = parseBody(schema, await request.json());
    if (d.fromCurrency === "VND") throw new ApiError(400, "Không cần tỷ giá cho đồng VND.");
    const rate = await prisma.exchangeRate.create({ data: { ...d, toCurrency: "VND" } });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "ExchangeRate",
      entityId: rate.id,
      action: "CREATE",
      newValues: d,
    });
    return NextResponse.json({ rate }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST /api/finance/exchange-rates]", error, "Không thể lưu tỷ giá.");
  }
}
