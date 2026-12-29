import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canSeeSupplierCosts, guideScope, withoutCosts } from "@/lib/auth/scope-where";
import { generateCode } from "@/lib/code-generator";
import { createGuideSchema, GUIDE_PRIVATE } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

export async function GET() {
  const auth = await requireApiPermission("guides", "view");
  if (auth.error) return auth.error;

  try {
    const guides = await prisma.guide.findMany({
      where: { AND: [{ deletedAt: null }, guideScope(auth)] },
      omit:
        auth.permissionMap["guides:edit"] || auth.session.role === "GUIDE" ? undefined : GUIDE_PRIVATE,
      include: {
        languages: true,
        user: { select: { email: true } },
        _count: { select: { assignments: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const seesRates = canSeeSupplierCosts(auth) || auth.session.role === "GUIDE";
    return NextResponse.json({
      guides: seesRates ? guides : withoutCosts(guides),
      permissions: auth.permissionMap,
      canLinkLogin: auth.session.role === "SUPER_ADMIN",
    });
  } catch (error) {
    console.error("[GET /api/guides]", error);
    return NextResponse.json({ error: "Không thể tải danh sách HDV." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("guides", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createGuideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu HDV không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const guide = await prisma.guide.create({
      data: {
        code: generateCode("GD"),
        fullName: d.fullName.trim(),
        phone: d.phone.trim(),
        email: d.email || null,
        guideType: d.guideType,
        licenseNumber: d.licenseNumber || null,
        licenseExpiry: d.licenseExpiry,
        foreignName: d.foreignName || null,
        dateOfBirth: d.dateOfBirth,
        idCardNumber: d.idCardNumber || null,
        operatingRegions: d.operatingRegions,
        defaultDailyRateVnd: d.defaultDailyRateVnd,
        languages: {
          create: d.languages.map((l) => ({
            languageCode: l.languageCode.toUpperCase(),
            proficiency: l.proficiency,
          })),
        },
      },
      include: { languages: true },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Guide",
      entityId: guide.id,
      action: "CREATE",
      newValues: { code: guide.code, fullName: guide.fullName },
    });

    return NextResponse.json({ guide }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/guides]", error);
    return NextResponse.json({ error: "Không thể tạo hồ sơ HDV." }, { status: 500 });
  }
}
