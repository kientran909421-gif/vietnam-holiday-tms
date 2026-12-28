import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, isDatabaseConfigured } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";
import { checkLoginRateLimit } from "@/lib/auth/rate-limit";
import { getClientIp } from "@/lib/auth/client-ip";
import { verifyPassword } from "@/lib/auth/password";

const loginSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(1, "Vui lòng nhập mật khẩu").max(200),
});

export async function POST(request: Request) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        {
          error:
            "Cơ sở dữ liệu PostgreSQL chưa được cấu hình (thiếu DATABASE_URL).",
        },
        { status: 503 }
      );
    }

    const ip = getClientIp(request.headers);
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const rateCheck = await checkLoginRateLimit(email, ip);
    if (!rateCheck.allowed) {
      await recordAuditLog({
        entityType: "Security",
        entityId: email,
        action: "LOGIN_RATE_LIMITED",
        ipAddress: ip,
      });
      return NextResponse.json(
        {
          error: `Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau ${rateCheck.retryAfterSeconds} giây.`,
        },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        role: true,
        employee: true,
        guide: { select: { id: true, fullName: true } },
      },
    });

    // Always compare, so response time does not reveal which emails exist.
    const valid = await verifyPassword(parsed.data.password, user?.passwordHash ?? null);

    if (!user || !user.isActive) {
      await recordAuditLog({
        actorUserId: user?.id,
        entityType: "User",
        entityId: email,
        action: "LOGIN_FAILED",
        newValues: { reason: user ? "ACCOUNT_INACTIVE" : "USER_NOT_FOUND", email },
        ipAddress: ip,
      });
      return NextResponse.json(
        { error: "Email, mật khẩu không chính xác hoặc tài khoản đã bị khóa." },
        { status: 401 }
      );
    }

    if (!valid) {
      await recordAuditLog({
        actorUserId: user.id,
        entityType: "User",
        entityId: email,
        action: "LOGIN_FAILED",
        newValues: { reason: "INVALID_PASSWORD", email },
        ipAddress: ip,
      });
      return NextResponse.json(
        { error: "Email, mật khẩu không chính xác hoặc tài khoản đã bị khóa." },
        { status: 401 }
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const sessionUser = {
      userId: user.id,
      email: user.email,
      fullName: user.employee?.fullName ?? user.guide?.fullName ?? user.email,
      role: user.role.code,
      employeeId: user.employee?.id,
      departmentId: user.employee?.departmentId,
      guideId: user.guide?.id,
      sessionVersion: user.sessionVersion,
    };

    await setSessionCookie(sessionUser);
    await recordAuditLog({
      actorUserId: user.id,
      entityType: "User",
      entityId: user.id,
      action: "LOGIN",
      newValues: { role: user.role.code },
      ipAddress: ip,
    });

    return NextResponse.json({ user: sessionUser });
  } catch (error) {
    console.error("[POST /api/auth/login]", error);
    return NextResponse.json(
      { error: "Không thể kết nối máy chủ cơ sở dữ liệu." },
      { status: 500 }
    );
  }
}
