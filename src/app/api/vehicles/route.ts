import { NextResponse } from "next/server";
import { z } from "zod";
import { VehicleOwnership, VehicleType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

const createVehicleSchema = z.object({
  plateNumber: z.string().min(4, "Vui lòng nhập biển số xe"),
  vehicleType: z.nativeEnum(VehicleType),
  seatCapacity: z.coerce.number().int().min(4).max(60),
  ownership: z.nativeEnum(VehicleOwnership).default("SUPPLIER"),
  supplierId: z.string().uuid().optional().nullable(),
  defaultDailyCostVnd: z.coerce.number().min(0).default(2500000),
});

export async function GET() {
  const auth = await requireApiPermission("vehicles", "view");
  if (auth.error) return auth.error;

  try {
    const [vehicles, suppliers] = await Promise.all([
      prisma.vehicle.findMany({
        where: { deletedAt: null },
        include: {
          supplier: { select: { id: true, name: true } },
          _count: { select: { assignments: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.supplier.findMany({
        where: { deletedAt: null, supplierType: "TRANSPORT" },
        select: { id: true, name: true },
      }),
    ]);

    return NextResponse.json({ vehicles, suppliers });
  } catch (error) {
    console.error("[GET /api/vehicles]", error);
    return NextResponse.json({ error: "Không thể tải danh sách phương tiện." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("vehicles", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createVehicleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu phương tiện không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const vehicle = await prisma.vehicle.create({
      data: {
        plateNumber: d.plateNumber.trim().toUpperCase(),
        vehicleType: d.vehicleType,
        seatCapacity: d.seatCapacity,
        ownership: d.ownership,
        supplierId: d.supplierId || null,
        defaultDailyCostVnd: d.defaultDailyCostVnd,
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Vehicle",
      entityId: vehicle.id,
      action: "CREATE",
      newValues: { plateNumber: vehicle.plateNumber, seatCapacity: vehicle.seatCapacity },
    });

    return NextResponse.json({ vehicle }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/vehicles]", error);
    return NextResponse.json({ error: "Không thể thêm phương tiện (có thể trùng biển số)." }, { status: 400 });
  }
}
