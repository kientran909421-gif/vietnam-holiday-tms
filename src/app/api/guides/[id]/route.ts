import { NextResponse } from "next/server";
import { z } from "zod";
import { GuideStatus } from "@prisma/client";
import { createGuideSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull, patchSchemaOf } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

const patchSchema = patchSchemaOf(createGuideSchema)
  .extend({
    status: z.nativeEnum(GuideStatus).optional(),
    /** Login account with the guide role. It decides which tours that person can see. */
    loginEmail: z.string().trim().toLowerCase().email().or(z.literal("")).optional(),
  });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("guides", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const { languages, loginEmail, ...fields } = d;
    if (loginEmail !== undefined && auth.session.role !== "SUPER_ADMIN") {
      throw new ApiError(403, "Chỉ Super Admin mới được gắn tài khoản đăng nhập cho HDV.");
    }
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
      let userId: string | null | undefined;
      if (loginEmail) {
        const user = await tx.user.findFirst({
          where: { email: loginEmail, isActive: true, role: { code: "GUIDE" } },
          include: { guide: { select: { id: true } } },
        });
        if (!user) throw new ApiError(400, "Không có tài khoản vai trò Hướng dẫn viên với email này.");
        if (user.guide && user.guide.id !== id) {
          throw new ApiError(409, "Tài khoản này đã gắn với một HDV khác.");
        }
        userId = user.id;
      } else if (loginEmail !== undefined) {
        userId = null;
      }
      return tx.guide.update({
        where: { id },
        data: { ...fields, userId },
        include: { languages: true },
      });
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Guide",
      entityId: id,
      action: "UPDATE",
      newValues: {
        ...d,
        licenseExpiry: undefined,
        dateOfBirth: undefined,
        idCardNumber: d.idCardNumber === undefined ? undefined : "(đã đổi)",
      },
    });
    return NextResponse.json({ guide });
  } catch (error) {
    return toErrorResponse("[PATCH /api/guides/:id]", error, "Không thể cập nhật hồ sơ HDV.");
  }
}
