import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";

export async function GET(request: Request) {
  const auth = await requireApiPermission("settings", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const filter = searchParams.get("filter") || "ALL";

    const logs = await prisma.auditLog.findMany({
      where:
        filter === "SECURITY"
          ? {
              action: {
                in: [
                  "ACCESS_DENIED",
                  "LOGIN_FAILED",
                  "LOGIN_RATE_LIMITED",
                  "UPDATE_USER_SECURITY",
                  "UPDATE_ROLE_PERMISSION",
                  "CREATE_USER",
                  "DELETE_USER",
                  "CHANGE_PASSWORD",
                  "RESET_PASSWORD",
                ],
              },
            }
          : {},
      include: {
        actorUser: {
          select: {
            email: true,
            role: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    });

    return NextResponse.json({ logs });
  } catch (error) {
    console.error("[GET /api/settings/audit-logs]", error);
    return NextResponse.json({ error: "Không thể tải nhật ký bảo mật." }, { status: 500 });
  }
}
