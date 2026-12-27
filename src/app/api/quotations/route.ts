import { NextResponse } from "next/server";
import { z } from "zod";
import {
  BusinessLine,
  CostBasis,
  ExpenseCategory,
  PricingMode,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { getDataScope } from "@/lib/auth/rbac";
import { generateCode } from "@/lib/code-generator";
import { calculateQuotationPricing } from "@/lib/pricing/calculator";
import { recordAuditLog } from "@/lib/audit";

const quoteItemSchema = z.object({
  dayNumber: z.coerce.number().int().optional().nullable(),
  category: z.nativeEnum(ExpenseCategory),
  description: z.string().min(2),
  costBasis: z.nativeEnum(CostBasis).default("PER_GROUP"),
  quantity: z.coerce.number().positive(),
  unitCostOriginal: z.coerce.number().min(0),
  currencyCode: z.string().length(3).default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
});

const createQuotationSchema = z.object({
  businessLine: z.nativeEnum(BusinessLine),
  title: z.string().min(3, "Vui lòng nhập tiêu đề báo giá"),
  tourId: z.string().uuid().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  travelAgentId: z.string().uuid().optional().nullable(),
  departureDate: z.string().optional().nullable(),
  returnDate: z.string().optional().nullable(),
  validUntil: z.string().optional().nullable(),
  currencyCode: z.string().length(3).default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  pricingMode: z.nativeEnum(PricingMode).default("MARKUP"),
  targetProfitPercent: z.coerce.number().min(0).max(95).default(15),
  payingPax: z.coerce.number().int().min(1).default(2),
  focPax: z.coerce.number().int().min(0).default(0),
  notes: z.string().optional().nullable(),
  items: z.array(quoteItemSchema).min(1, "Cần ít nhất 1 hạng mục chi phí"),
});

export async function GET(request: Request) {
  const auth = await requireApiPermission("quotations", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const where: Prisma.QuotationWhereInput = {
      deletedAt: null,
      ...(bl === "DOMESTIC" || bl === "INBOUND"
        ? { businessLine: bl as BusinessLine }
        : {}),
      ...(auth.scope === "OWN" && auth.session.employeeId
        ? { salesStaffId: auth.session.employeeId }
        : auth.scope === "DEPARTMENT" && auth.departmentEmployeeIds.length > 0
        ? { salesStaffId: { in: auth.departmentEmployeeIds } }
        : {}),
    };

    const [quotations, tours, customers, agents, exchangeRates] = await Promise.all([
      prisma.quotation.findMany({
        where,
        include: {
          tour: { select: { id: true, code: true, name: true } },
          customer: { select: { id: true, code: true, fullName: true } },
          travelAgent: { select: { id: true, code: true, companyName: true } },
          salesStaff: { select: { id: true, fullName: true } },
          booking: { select: { id: true, code: true } },
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            include: { items: true, paxTiers: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
      prisma.tour.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true, businessLine: true, durationDays: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.customer.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, fullName: true, customerType: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.travelAgent.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, companyName: true, market: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.exchangeRate.findMany({
        orderBy: { effectiveFrom: "desc" },
        take: 20,
      }),
    ]);

    return NextResponse.json({ quotations, tours, customers, agents, exchangeRates });
  } catch (error) {
    console.error("[GET /api/quotations]", error);
    return NextResponse.json({ error: "Không thể tải danh sách báo giá." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("quotations", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createQuotationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu báo giá không hợp lệ" },
        { status: 400 }
      );
    }

    if (!auth.session.employeeId) {
      return NextResponse.json(
        { error: "Tài khoản chưa được liên kết hồ sơ nhân viên." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const calc = calculateQuotationPricing({
      items: d.items,
      payingPax: d.payingPax,
      focPax: d.focPax,
      pricingMode: d.pricingMode,
      targetProfitPercent: d.targetProfitPercent,
      quoteExchangeRate: d.exchangeRate,
    });

    const quotation = await prisma.quotation.create({
      data: {
        code: generateCode("QT"),
        businessLine: d.businessLine,
        title: d.title.trim(),
        tourId: d.tourId || null,
        customerId: d.customerId || null,
        travelAgentId: d.travelAgentId || null,
        departureDate: d.departureDate ? new Date(d.departureDate) : null,
        returnDate: d.returnDate ? new Date(d.returnDate) : null,
        validUntil: d.validUntil ? new Date(d.validUntil) : null,
        currencyCode: d.currencyCode,
        exchangeRate: d.exchangeRate,
        exchangeRateAt: new Date(),
        salesStaffId: auth.session.employeeId,
        status: "DRAFT",
        versions: {
          create: {
            versionNumber: 1,
            pricingMode: d.pricingMode,
            targetProfitPercent: d.targetProfitPercent,
            totalCostVnd: calc.totalCostVnd,
            totalSellOriginal: calc.totalSellOriginal,
            totalSellVnd: calc.totalSellVnd,
            estimatedProfitVnd: calc.estimatedProfitVnd,
            notes: d.notes || null,
            paxTiers: {
              create: {
                tierLabel:
                  d.focPax > 0 ? `${d.payingPax}+${d.focPax} FOC` : `${d.payingPax} khách`,
                payingPax: d.payingPax,
                focPax: d.focPax,
                totalCostVnd: calc.totalCostVnd,
                sellPricePerPaxOriginal: calc.sellPricePerPaxOriginal,
                totalSellOriginal: calc.totalSellOriginal,
                estimatedProfitVnd: calc.estimatedProfitVnd,
              },
            },
            items: {
              create: d.items.map((item) => {
                const multiplier =
                  item.costBasis === "PER_PAX"
                    ? calc.totalPax
                    : item.costBasis === "PER_ROOM"
                    ? Math.ceil(calc.totalPax / 2)
                    : 1;
                const totalCostVnd =
                  item.unitCostOriginal * item.exchangeRate * item.quantity * multiplier;
                return {
                  dayNumber: item.dayNumber ?? null,
                  category: item.category,
                  description: item.description,
                  costBasis: item.costBasis,
                  quantity: item.quantity,
                  unitCostOriginal: item.unitCostOriginal,
                  currencyCode: item.currencyCode,
                  exchangeRate: item.exchangeRate,
                  totalCostVnd: Number(totalCostVnd.toFixed(2)),
                };
              }),
            },
          },
        },
      },
      include: { versions: { include: { items: true, paxTiers: true } } },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Quotation",
      entityId: quotation.id,
      action: "CREATE",
      newValues: {
        code: quotation.code,
        totalSellOriginal: calc.totalSellOriginal,
        currencyCode: d.currencyCode,
      },
    });

    return NextResponse.json({ quotation }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/quotations]", error);
    return NextResponse.json({ error: "Không thể tạo báo giá." }, { status: 500 });
  }
}
