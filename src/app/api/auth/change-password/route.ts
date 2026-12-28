import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { getLiveSession, setSessionCookie, toSessionUser } from "@/lib/auth/session";
import { hashPassword, newPasswordSchema, verifyPassword } from "@/lib/auth/password";
import { checkLoginRateLimit } from "@/lib/auth/rate-limit";
import { getClientIp } from "@/lib/auth/client-ip";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại"),
  newPassword: newPasswordSchema,
});

/** Changes the signed-in user's own password and signs out every other device. */
export async function POST(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) throw new ApiError(401, "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.");
    const { currentPassword, newPassword } = parseBody(schema, await request.json());

    const ip = getClientIp(request.headers);
    const rate = await checkLoginRateLimit(live.email, ip);
    if (!rate.allowed) throw new ApiError(429, "Quá nhiều lần nhập sai. Vui lòng thử lại sau 15 phút.");

    const user = await prisma.user.findUniqueOrThrow({ where: { id: live.userId } });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      await recordAuditLog({
        actorUserId: user.id,
        entityType: "User",
        entityId: user.email,
        action: "LOGIN_FAILED",
        newValues: { reason: "WRONG_CURRENT_PASSWORD" },
        ipAddress: ip,
      });
      throw new ApiError(400, "Mật khẩu hiện tại không đúng.");
    }
    if (currentPassword === newPassword) {
      throw new ApiError(400, "Mật khẩu mới phải khác mật khẩu hiện tại.");
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
    });
    await setSessionCookie(toSessionUser({ ...live, sessionVersion: updated.sessionVersion }));
    await recordAuditLog({
      actorUserId: user.id,
      entityType: "User",
      entityId: user.id,
      action: "CHANGE_PASSWORD",
      ipAddress: ip,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[POST /api/auth/change-password]", error, "Không thể đổi mật khẩu.");
  }
}
