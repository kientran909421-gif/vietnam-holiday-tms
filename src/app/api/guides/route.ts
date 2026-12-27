import { NextResponse } from "next/server";
import { z } from "zod";
import { GuideType, LanguageProficiency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createGuideSchema = z.object({
  fullName: z.string().min(2),
  phone: z.string().min(8),
  email: z.string().email().optional().or(z.literal("")),
  guideType: z.nativeEnum(GuideType).default("BOTH"),
  licenseNumber: z.string().optional().nullable(),
  operatingRegions: z.array(z.string()).default(["Miền Bắc"]),
  defaultDailyRateVnd: z.coerce.number().min(0).default(1000000),
  languages: z
    .array(
      z.object({
        languageCode: z.string().min(2).max(10),
        proficiency: z.nativeEnum(LanguageProficiency).default("FLUENT"),
      })
    )
    .default([{ languageCode: "VI", proficiency: "NATIVE" }]),
});

export async function GET() {
  const auth = await requireApiPermission("guides", "view");
  if (auth.error) return auth.error;

  try {
    const guides = await prisma.guide.findMany({
      where: { deletedAt: null },
      include: {
        languages: true,
        _count: { select: { assignments: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ guides });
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
