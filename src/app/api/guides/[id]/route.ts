import { NextResponse } from "next/server";
import { z } from "zod";
import { GuideStatus } from "@prisma/client";
import { createGuideSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

const patchSchema = createGuideSchema
  .partial()
  .extend({ status: z.nativeEnum(GuideStatus).optional() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("guides", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const { languages, ...fields } = d;
    const guide = await prisma.$transaction(async (tx) => {
      const existing = await tx.guide.findUnique({ where: { id } });
      if (!existing || existing.deletedAt) throw new ApiError(404, "Không tìm thấy HDV.");
      if (languages) {
        await tx.guideLanguage.deleteMany({ where: { guideId: id } });
        await tx.guideLanguage.createMany({
          data: languages.map((l) => ({
            guideId: id,
            languageCode: l.languageCode.toUpperCase(),
            proficiency: l.proficiency,
          })),
          skipDuplicates: true,
        });
      }
      return tx.guide.update({ where: { id }, data: fields, include: { languages: true } });
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Guide",
      entityId: id,
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ guide });
  } catch (error) {
    return toErrorResponse("[PATCH /api/guides/:id]", error, "Không thể cập nhật hồ sơ HDV.");
  }
}
