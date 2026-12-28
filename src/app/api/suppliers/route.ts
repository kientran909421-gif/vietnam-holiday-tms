import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { createSupplierSchema } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

export async function GET() {
  const auth = await requireApiPermission("suppliers", "view");
  if (auth.error) return auth.error;

  try {
    const suppliers = await prisma.supplier.findMany({
      where: { deletedAt: null },
      omit: { bankInfo: !["SUPER_ADMIN", "ACCOUNTANT", "OPS_MGR"].includes(auth.session.role) },
      include: {
        _count: { select: { services: true, serviceOrders: true, payables: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ suppliers, permissions: auth.permissionMap });
  } catch (error) {
    console.error("[GET /api/suppliers]", error);
    return NextResponse.json({ error: "Không thể tải danh sách nhà cung cấp." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("suppliers", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createSupplierSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu NCC không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const supplier = await prisma.supplier.create({
      data: {
        code: generateCode("SUP"),
        name: d.name.trim(),
        supplierType: d.supplierType,
        city: d.city || null,
        address: d.address || null,
        contactName: d.contactName || null,
        phone: d.phone || null,
        email: d.email || null,
        paymentTerms: d.paymentTerms || "Thanh toán sau tour 7 ngày",
        notes: d.notes || null,
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Supplier",
      entityId: supplier.id,
      action: "CREATE",
      newValues: { code: supplier.code, name: supplier.name, type: supplier.supplierType },
    });

    return NextResponse.json({ supplier }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/suppliers]", error);
    return NextResponse.json({ error: "Không thể tạo nhà cung cấp." }, { status: 500 });
  }
}
