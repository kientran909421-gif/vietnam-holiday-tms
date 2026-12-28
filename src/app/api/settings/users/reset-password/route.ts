import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { requireApiPermission } from "@/lib/auth/session";
import { hashPassword, newPasswordSchema } from "@/lib/auth/password";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({ userId: z.string().uuid(), newPassword: newPasswordSchema });

/** Super Admin sets a new password for someone else and signs them out everywhere. */
export async function POST(request: Request) {
  const auth = await requireApiPermission("settings", "edit");
  if (auth.error) return auth.error;

  try {
    if (auth.session.role !== "SUPER_ADMIN") {
      throw new ApiError(403, "Chỉ Super Admin mới được đặt lại mật khẩu.");
    }
    const { userId, newPassword } = parseBody(schema, await request.json());
    if (userId === auth.session.userId) {
      throw new ApiError(400, "Hãy dùng chức năng Đổi mật khẩu cho tài khoản của chính bạn.");
    }
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw new ApiError(404, "Không tìm thấy tài khoản.");

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "User",
      entityId: userId,
      action: "RESET_PASSWORD",
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[POST reset-password]", error, "Không thể đặt lại mật khẩu.");
  }
}
