import { NextResponse } from "next/server";
import { z } from "zod";
import { CustomerSource, CustomerType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { getDataScope } from "@/lib/auth/rbac";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createCustomerSchema = z.object({
  customerType: z.nativeEnum(CustomerType),
  fullName: z.string().min(2, "Vui lòng nhập họ tên"),
  passportName: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email("Email không hợp lệ").optional().or(z.literal("")),
  nationality: z.string().optional().nullable(),
  language: z.string().optional().nullable(),
  countryOfResidence: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  taxCode: z.string().optional().nullable(),
  source: z.nativeEnum(CustomerSource).default("OTHER"),
  dietaryRequirements: z.string().optional().nullable(),
  specialRequests: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiPermission("crm", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const q = searchParams.get("q")?.trim();
    const where: Prisma.CustomerWhereInput = {
      deletedAt: null,
      ...(type && type !== "ALL" ? { customerType: type as CustomerType } : {}),
      ...(auth.scope === "OWN" && auth.session.employeeId
        ? { assignedSalesId: auth.session.employeeId }
        : auth.scope === "DEPARTMENT" && auth.departmentEmployeeIds.length > 0
        ? { assignedSalesId: { in: auth.departmentEmployeeIds } }
        : auth.scope === "ASSIGNED" && auth.session.employeeId
        ? {
            bookings: {
              some: { departure: { opsStaffId: auth.session.employeeId } },
            },
          }
        : {}),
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

    return NextResponse.json({ customers });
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
            error: `Phát hiện khách hàng trùng lặp: ${duplicate.fullName} (${duplicate.code})`,
            duplicateId: duplicate.id,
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
