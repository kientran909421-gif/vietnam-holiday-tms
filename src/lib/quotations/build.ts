import { z } from "zod";
import { CostBasis, ExpenseCategory, PricingMode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api-error";
import type { AuthorizedApiContext } from "@/lib/auth/session";
import { customerScope, scopeFor } from "@/lib/auth/scope-where";
import { agentDetailsSchema } from "@/lib/quotations/agent-details";
import { calculateQuotationPricing } from "@/lib/pricing/calculator";
import {
  assertCurrencyRate,
  currencyCodeSchema,
  dateOnlySchema,
  round2,
  toDate,
} from "@/lib/validation";

/** An empty date field in the form means no date. */
const optionalDate = dateOnlySchema.optional().nullable().or(z.literal(""));

export const quoteItemSchema = z.object({
  dayNumber: z.coerce.number().int().optional().nullable(),
  category: z.nativeEnum(ExpenseCategory),
  description: z.string().min(2),
  costBasis: z.nativeEnum(CostBasis).default("PER_GROUP"),
  quantity: z.coerce.number().positive(),
  unitCostOriginal: z.coerce.number().min(0),
  currencyCode: currencyCodeSchema.default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
});

export const quotationSchema = z.object({
  businessLine: z.enum(["DOMESTIC", "INBOUND"]),
  title: z.string().min(3, "Vui lòng nhập tiêu đề báo giá"),
  tourId: z.string().uuid().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  travelAgentId: z.string().uuid().optional().nullable(),
  departureDate: optionalDate,
  returnDate: optionalDate,
  validUntil: optionalDate,
  currencyCode: currencyCodeSchema.default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  pricingMode: z.nativeEnum(PricingMode).default("MARKUP"),
  targetProfitPercent: z.coerce.number().min(0).max(95).default(15),
  payingPax: z.coerce.number().int().min(1).default(2),
  focPax: z.coerce.number().int().min(0).default(0),
  notes: z.string().optional().nullable(),
  agentDetails: agentDetailsSchema.optional().nullable(),
  items: z.array(quoteItemSchema).min(1, "Cần ít nhất 1 hạng mục chi phí"),
});

export type QuotationInput = z.output<typeof quotationSchema>;

/** Business checks shared by a new quotation and a new version of one. */
export async function assertQuotationInput(
  auth: AuthorizedApiContext,
  d: QuotationInput,
  currentCustomerId?: string | null
): Promise<void> {
  assertCurrencyRate(d.currencyCode, d.exchangeRate, "tiền báo giá");
  d.items.forEach((item, index) =>
    assertCurrencyRate(item.currencyCode, item.exchangeRate, `hạng mục ${index + 1}`)
  );
  if (d.departureDate && d.returnDate && d.returnDate < d.departureDate) {
    throw new ApiError(400, "Ngày kết thúc không được nhỏ hơn ngày khởi hành.");
  }
  if (d.tourId) {
    const tour = await prisma.tour.findUnique({ where: { id: d.tourId } });
    if (!tour || tour.deletedAt) throw new ApiError(400, "Không tìm thấy tour đã chọn.");
    if (tour.businessLine !== d.businessLine) {
      throw new ApiError(400, "Tour đã chọn không thuộc mảng kinh doanh của báo giá.");
    }
  }
  if (d.customerId && d.customerId !== currentCustomerId) {
    const crm = await scopeFor(auth, "crm");
    const customer =
      crm &&
      (await prisma.customer.findFirst({
        where: { AND: [{ id: d.customerId, deletedAt: null }, customerScope(crm)] },
        select: { id: true },
      }));
    if (!customer) {
      throw new ApiError(400, "Không tìm thấy khách hàng, hoặc khách do nhân viên khác phụ trách.");
    }
  }
}

export function quotationHeader(d: QuotationInput) {
  return {
    title: d.title.trim(),
    tourId: d.tourId || null,
    customerId: d.customerId || null,
    travelAgentId: d.travelAgentId || null,
    departureDate: d.departureDate ? toDate(d.departureDate) : null,
    returnDate: d.returnDate ? toDate(d.returnDate) : null,
    validUntil: d.validUntil ? toDate(d.validUntil) : null,
    currencyCode: d.currencyCode,
    exchangeRate: d.exchangeRate,
    exchangeRateAt: new Date(),
  };
}

export function quotationVersion(d: QuotationInput, versionNumber: number) {
  const calc = calculateQuotationPricing({
    items: d.items,
    payingPax: d.payingPax,
    focPax: d.focPax,
    pricingMode: d.pricingMode,
    targetProfitPercent: d.targetProfitPercent,
    quoteExchangeRate: d.exchangeRate,
  });
  const multiplier = {
    PER_PAX: calc.totalPax,
    PER_ROOM: Math.ceil(calc.totalPax / 2),
    PER_GROUP: 1,
  };
  return {
    versionNumber,
    pricingMode: d.pricingMode,
    targetProfitPercent: d.targetProfitPercent,
    totalCostVnd: calc.totalCostVnd,
    totalSellOriginal: calc.totalSellOriginal,
    totalSellVnd: calc.totalSellVnd,
    estimatedProfitVnd: calc.estimatedProfitVnd,
    notes: d.notes || null,
    itinerarySnapshot: d.agentDetails ?? undefined,
    paxTiers: {
      create: {
        tierLabel: d.focPax > 0 ? `${d.payingPax}+${d.focPax} FOC` : `${d.payingPax} khách`,
        payingPax: d.payingPax,
        focPax: d.focPax,
        totalCostVnd: calc.totalCostVnd,
        sellPricePerPaxOriginal: calc.sellPricePerPaxOriginal,
        totalSellOriginal: calc.totalSellOriginal,
        estimatedProfitVnd: calc.estimatedProfitVnd,
      },
    },
    items: {
      create: d.items.map((item) => ({
        dayNumber: item.dayNumber ?? null,
        category: item.category,
        description: item.description,
        costBasis: item.costBasis,
        quantity: item.quantity,
        unitCostOriginal: item.unitCostOriginal,
        currencyCode: item.currencyCode,
        exchangeRate: item.exchangeRate,
        totalCostVnd: round2(
          item.unitCostOriginal * item.exchangeRate * item.quantity * multiplier[item.costBasis]
        ),
      })),
    },
  };
}
