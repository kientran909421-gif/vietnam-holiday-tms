import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { DataScope } from "@prisma/client";
import type { ActionKey, ModuleKey } from "./rbac";
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
  type SessionUser,
} from "./jwt";
import {
  checkLivePermission,
  getDepartmentEmployeeIds,
  getLiveUserAuth,
  type LiveUserAuthContext,
} from "./permissions-db";
import { recordAuditLog } from "@/lib/audit";

export { SESSION_COOKIE_NAME, signSessionToken, verifySessionToken, type SessionUser };

export interface AuthorizedApiContext {
  session: SessionUser;
  scope: DataScope;
  departmentEmployeeIds: string[];
  permissionMap: Record<string, DataScope>;
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/** The signed-in user, or null when the account is disabled or the token was revoked. */
export async function getLiveSession(): Promise<LiveUserAuthContext | null> {
  const token = await getSession();
  if (!token) return null;
  const live = await getLiveUserAuth(token.userId);
  if (!live || !live.isActive || live.sessionVersion !== (token.sessionVersion ?? 0)) return null;
  return live;
}

export function toSessionUser(live: LiveUserAuthContext): SessionUser {
  return {
    userId: live.userId,
    email: live.email,
    fullName: live.fullName,
    role: live.role,
    employeeId: live.employeeId,
    departmentId: live.departmentId,
    guideId: live.guideId,
    sessionVersion: live.sessionVersion,
  };
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = await signSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * Authoritative Backend RBAC + Live DB Account Status + DataScope Guard.
 */
export async function requireApiPermission(
  module: ModuleKey,
  action: ActionKey
): Promise<
  (AuthorizedApiContext & { error?: never }) | { session?: never; error: NextResponse }
> {
  const tokenSession = await getSession();
  if (!tokenSession) {
    return {
      error: NextResponse.json(
        { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
        { status: 401 }
      ),
    };
  }

  const live = await getLiveSession();
  if (!live) {
    await clearSessionCookie();
    return {
      error: NextResponse.json(
        { error: "Phiên đăng nhập đã hết hiệu lực hoặc tài khoản đã bị khóa. Vui lòng đăng nhập lại." },
        { status: 401 }
      ),
    };
  }

  const scope = checkLivePermission(live, module, action);
  if (!scope) {
    await recordAuditLog({
      actorUserId: live.userId,
      entityType: "Security",
      entityId: `${module}:${action}`,
      action: "ACCESS_DENIED",
      newValues: { role: live.role, module, attemptedAction: action },
    });

    return {
      error: NextResponse.json(
        {
          error: `Từ chối truy cập (403): Vai trò ${live.role} không có quyền '${action}' trên phân hệ '${module}'.`,
        },
        { status: 403 }
      ),
    };
  }

  const departmentEmployeeIds =
    scope === "DEPARTMENT" ? await getDepartmentEmployeeIds(live.departmentId) : [];

  return {
    session: toSessionUser(live),
    scope,
    departmentEmployeeIds,
    permissionMap: live.permissionMap,
  };
}
