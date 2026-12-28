import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getLiveSession } from "@/lib/auth/session";

export async function GET() {
  const session = await getLiveSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    return NextResponse.json({ notifications });
  } catch (error) {
    console.error("[GET /api/notifications]", error);
    return NextResponse.json({ error: "Không thể tải thông báo." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getLiveSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = z
      .object({ id: z.string().uuid().optional() })
      .parse(await request.json());
    await prisma.notification.updateMany({
      // Without an id every unread notification is marked as read.
      where: { ...(id ? { id } : {}), userId: session.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/notifications]", error);
    return NextResponse.json({ error: "Không thể cập nhật thông báo." }, { status: 500 });
  }
}
