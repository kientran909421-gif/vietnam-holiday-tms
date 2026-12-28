import { NextResponse } from "next/server";
import { getLiveSession, toSessionUser } from "@/lib/auth/session";

export async function GET() {
  const live = await getLiveSession();
  if (!live) {
    return NextResponse.json({ user: null, permissions: {} }, { status: 401 });
  }
  return NextResponse.json({ user: toSessionUser(live), permissions: live.permissionMap });
}
