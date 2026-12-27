import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma, isDatabaseConfigured } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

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
            "Cơ sở dữ liệu PostgreSQL chưa được cấu hình (thiếu DATABASE_URL). Vui lòng thiết lập file .env và chạy prisma db push + seed.",
        },
        { status: 503 }
      );
    }

    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        role: true,
        employee: true,
      },
    });

    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không chính xác." },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không chính xác." },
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
      fullName: user.employee?.fullName ?? user.email,
      role: user.role.code,
      employeeId: user.employee?.id,
      departmentId: user.employee?.departmentId,
    };

    await setSessionCookie(sessionUser);
    await recordAuditLog({
      actorUserId: user.id,
      entityType: "User",
      entityId: user.id,
      action: "LOGIN",
    });

    return NextResponse.json({ user: sessionUser });
  } catch (error) {
    console.error("[POST /api/auth/login]", error);
    return NextResponse.json(
      { error: "Không thể kết nối máy chủ cơ sở dữ liệu. Vui lòng kiểm tra PostgreSQL." },
      { status: 500 }
    );
  }
}
