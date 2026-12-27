import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma, isDatabaseConfigured } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";
import {
  checkLoginRateLimit,
  clearFailedLogin,
  recordFailedLogin,
} from "@/lib/auth/rate-limit";

const loginSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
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

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const rateKey = `${ip}:${email}`;
    const rateCheck = checkLoginRateLimit(rateKey);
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

    if (!user || !user.isActive) {
      recordFailedLogin(rateKey);
      await recordAuditLog({
        actorUserId: user?.id,
        entityType: "User",
        entityId: user?.id ?? email,
        action: "LOGIN_FAILED",
        newValues: { reason: user ? "ACCOUNT_INACTIVE" : "USER_NOT_FOUND", email },
        ipAddress: ip,
      });
      return NextResponse.json(
        { error: "Email, mật khẩu không chính xác hoặc tài khoản đã bị khóa." },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      recordFailedLogin(rateKey);
      await recordAuditLog({
        actorUserId: user.id,
        entityType: "User",
        entityId: user.id,
        action: "LOGIN_FAILED",
        newValues: { reason: "INVALID_PASSWORD" },
        ipAddress: ip,
      });
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không chính xác." },
        { status: 401 }
      );
    }

    clearFailedLogin(rateKey);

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
