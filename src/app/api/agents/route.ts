import { NextResponse } from "next/server";
import { InboundMarket, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { createAgentSchema } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

export async function GET(request: Request) {
  const auth = await requireApiPermission("agents", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const market = searchParams.get("market");
    const where: Prisma.TravelAgentWhereInput = {
      deletedAt: null,
      ...(market && market in InboundMarket ? { market: market as InboundMarket } : {}),
    };

    const agents = await prisma.travelAgent.findMany({
      where,
      include: {
        contacts: { where: { isPrimary: true }, take: 1 },
        assignedSales: { select: { id: true, fullName: true } },
        _count: { select: { bookings: true, quotations: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    const debts = await prisma.customerReceivable.groupBy({
      by: ["travelAgentId"],
      where: { travelAgentId: { in: agents.map((a) => a.id) }, status: { not: "PAID" } },
      _sum: { outstandingVnd: true },
    });
    const debtOf = new Map(debts.map((d) => [d.travelAgentId, Number(d._sum.outstandingVnd ?? 0)]));
    return NextResponse.json({
      agents: agents.map((a) => ({ ...a, currentBalanceVnd: debtOf.get(a.id) ?? 0 })),
      permissions: auth.permissionMap,
    });
  } catch (error) {
    console.error("[GET /api/agents]", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách đại lý đối tác." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("agents", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createAgentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu đại lý không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const agent = await prisma.travelAgent.create({
      data: {
        code: generateCode("AGT"),
        companyName: d.companyName.trim(),
        country: d.country.trim(),
        market: d.market,
        website: d.website || null,
        preferredLanguage: d.preferredLanguage || "English",
        paymentTerms: d.paymentTerms || "Thanh toán trước khởi hành 14 ngày",
        defaultCommissionRate: d.defaultCommissionRate,
        creditLimitVnd: d.creditLimitVnd,
        assignedSalesId: auth.session.employeeId ?? null,
        notes: d.notes || null,
        ...(d.contactName
          ? {
              contacts: {
                create: {
                  fullName: d.contactName,
                  email: d.contactEmail || null,
                  phone: d.contactPhone || null,
                  isPrimary: true,
                },
              },
            }
          : {}),
      },
      include: { contacts: true },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "TravelAgent",
      entityId: agent.id,
      action: "CREATE",
      newValues: { code: agent.code, companyName: agent.companyName, market: agent.market },
    });

    return NextResponse.json({ agent }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/agents]", error);
    return NextResponse.json(
      { error: "Không thể tạo đại lý đối tác." },
      { status: 500 }
    );
  }
}
