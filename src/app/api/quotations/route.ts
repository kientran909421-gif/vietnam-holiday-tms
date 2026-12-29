import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import { customerScope, quotationScope, scopeFor, withoutCosts } from "@/lib/auth/scope-where";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { generateCode } from "@/lib/code-generator";
import {
  assertQuotationInput,
  quotationHeader,
  quotationSchema,
  quotationVersion,
} from "@/lib/quotations/build";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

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
      AND: [quotationScope(auth)],
    };

    const crm = await scopeFor(auth, "crm");

    const [quotations, tours, customers, agents, exchangeRates, company] = await Promise.all([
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
      crm
        ? prisma.customer.findMany({
            where: { AND: [{ deletedAt: null }, customerScope(crm)] },
            select: { id: true, code: true, fullName: true, customerType: true },
            orderBy: { createdAt: "desc" },
          })
        : [],
      auth.permissionMap["agents:view"]
        ? prisma.travelAgent.findMany({
            where: { deletedAt: null },
            select: { id: true, code: true, companyName: true, market: true },
            orderBy: { createdAt: "desc" },
          })
        : [],
      prisma.exchangeRate.findMany({
        distinct: ["fromCurrency"],
        orderBy: [{ fromCurrency: "asc" }, { effectiveFrom: "desc" }],
      }),
      prisma.companyProfile.findUnique({
        where: { id: 1 },
        select: { legalName: true, agentContact: true, agentTerms: true },
      }),
    ]);

    // Whoever builds quotations types the costs in, so only pure viewers lose them.
    const seesCosts =
      canViewCostAndProfit(auth.session.role) || Boolean(auth.permissionMap["quotations:create"]);
    return NextResponse.json({
      quotations: seesCosts ? quotations : withoutCosts(quotations),
      canViewCosts: seesCosts,
      tours,
      customers,
      agents,
      exchangeRates,
      company,
      permissions: auth.permissionMap,
    });
  } catch (error) {
    console.error("[GET /api/quotations]", error);
    return NextResponse.json({ error: "Không thể tải danh sách báo giá." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("quotations", "create");
  if (auth.error) return auth.error;

  try {
    const d = parseBody(quotationSchema, await request.json(), "Dữ liệu báo giá không hợp lệ");
    if (!auth.session.employeeId) {
      throw new ApiError(400, "Tài khoản chưa được liên kết hồ sơ nhân viên.");
    }
    await assertQuotationInput(auth, d);

    const quotation = await prisma.quotation.create({
      data: {
        code: generateCode("QT"),
        businessLine: d.businessLine,
        ...quotationHeader(d),
        salesStaffId: auth.session.employeeId,
        status: "DRAFT",
        versions: { create: quotationVersion(d, 1) },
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
        totalSellOriginal: Number(quotation.versions[0].totalSellOriginal),
        currencyCode: d.currencyCode,
      },
    });
    return NextResponse.json({ quotation }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST /api/quotations]", error, "Không thể tạo báo giá.");
  }
}
