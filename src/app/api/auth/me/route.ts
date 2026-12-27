import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getLiveUserAuth } from "@/lib/auth/permissions-db";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null, permissions: {} }, { status: 401 });
  }

  const live = await getLiveUserAuth(session.userId);
  if (!live || !live.isActive) {
    return NextResponse.json({ user: null, permissions: {} }, { status: 401 });
  }

  return NextResponse.json({
    user: {
      userId: live.userId,
      email: live.email,
      fullName: live.fullName,
      role: live.role,
      employeeId: live.employeeId,
      departmentId: live.departmentId,
      guideId: live.guideId,
    },
    permissions: live.permissionMap,
  });
}
