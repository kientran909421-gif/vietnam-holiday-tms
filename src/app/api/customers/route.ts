import { NextResponse } from "next/server";
import { CustomerType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { customerScope } from "@/lib/auth/scope-where";
import { generateCode } from "@/lib/code-generator";
import { createCustomerSchema } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

export async function GET(request: Request) {
  const auth = await requireApiPermission("crm", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const q = searchParams.get("q")?.trim();
    const where: Prisma.CustomerWhereInput = {
      deletedAt: null,
      ...(type && type in CustomerType ? { customerType: type as CustomerType } : {}),
      AND: [customerScope(auth)],
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { code: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { nationality: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const customers = await prisma.customer.findMany({
      where,
      include: {
        assignedSales: { select: { id: true, fullName: true } },
        _count: { select: { bookings: true, interactions: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    // The stored total was never maintained, so it is added up from receipts and refunds.
    const ids = customers.map((c) => c.id);
    const [paid, refunds] = await Promise.all([
      prisma.payment.groupBy({
        by: ["customerId"],
        where: { customerId: { in: ids }, status: "CONFIRMED" },
        _sum: { vndAmount: true },
      }),
      prisma.refund.findMany({
        where: { status: "PAID", booking: { customerId: { in: ids } } },
        select: { vndAmount: true, booking: { select: { customerId: true } } },
      }),
    ]);
    const spent = new Map(paid.map((p) => [p.customerId, Number(p._sum.vndAmount ?? 0)]));
    for (const r of refunds) {
      spent.set(r.booking.customerId, (spent.get(r.booking.customerId) ?? 0) - Number(r.vndAmount));
    }

    return NextResponse.json({
      customers: customers.map((c) => ({ ...c, totalSpentVnd: spent.get(c.id) ?? 0 })),
      permissions: auth.permissionMap,
    });
  } catch (error) {
    console.error("[GET /api/customers]", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách khách hàng từ cơ sở dữ liệu." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("crm", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createCustomerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu khách hàng không hợp lệ" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const normalizedEmail = data.email ? data.email.trim().toLowerCase() : null;
    const normalizedPhone = data.phone ? data.phone.trim() : null;

    // Duplicate detection by phone or email
    if (normalizedPhone || normalizedEmail) {
      const duplicate = await prisma.customer.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
            ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
          ],
        },
      });
      if (duplicate) {
        return NextResponse.json(
          {
            // The match can belong to another salesperson, so only the code is shown.
            error: `Số điện thoại hoặc email này đã có trong hồ sơ khách ${duplicate.code}.`,
          },
          { status: 409 }
        );
      }
    }

    const customer = await prisma.customer.create({
      data: {
        code: generateCode("CUS"),
        customerType: data.customerType,
        fullName: data.fullName.trim(),
        passportName: data.passportName || null,
        phone: normalizedPhone,
        email: normalizedEmail,
        nationality: data.nationality || (data.customerType === "DOMESTIC" ? "Việt Nam" : null),
        language: data.language || (data.customerType === "DOMESTIC" ? "Tiếng Việt" : "English"),
        countryOfResidence: data.countryOfResidence || null,
        address: data.address || null,
        taxCode: data.taxCode || null,
        source: data.source,
        dietaryRequirements: data.dietaryRequirements || null,
        specialRequests: data.specialRequests || null,
        notes: data.notes || null,
        assignedSalesId: auth.session.employeeId ?? null,
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Customer",
      entityId: customer.id,
      action: "CREATE",
      newValues: { code: customer.code, fullName: customer.fullName },
    });

    return NextResponse.json({ customer }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/customers]", error);
    return NextResponse.json(
      { error: "Không thể tạo khách hàng mới." },
      { status: 500 }
    );
  }
}
