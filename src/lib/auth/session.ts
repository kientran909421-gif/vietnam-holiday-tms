import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { DataScope, RoleCode } from "@prisma/client";
import type { ActionKey, ModuleKey } from "./rbac";
import {
  checkLivePermission,
  getDepartmentEmployeeIds,
  getLiveUserAuth,
} from "./permissions-db";
import { recordAuditLog } from "@/lib/audit";

export const SESSION_COOKIE_NAME = "vh_tms_session";

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  role: RoleCode;
  employeeId?: string;
  departmentId?: string;
  guideId?: string;
}

export interface AuthorizedApiContext {
  session: SessionUser;
  scope: DataScope;
  departmentEmployeeIds: string[];
  permissionMap: Record<string, DataScope>;
}

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === "production") {
    if (!secret || secret.length < 32) {
      throw new Error(
        "CRITICAL SECURITY ERROR: AUTH_SECRET must be set (>= 32 characters) in production."
      );
    }
    return new TextEncoder().encode(secret);
  }
  return new TextEncoder().encode(
    secret || "vietnam-holiday-dev-only-secret-change-in-production-32chars"
  );
}

export async function signSessionToken(payload: SessionUser): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.userId || !payload.email || !payload.role) return null;
    return {
      userId: String(payload.userId),
      email: String(payload.email),
      fullName: String(payload.fullName || payload.email),
      role: payload.role as RoleCode,
      employeeId: payload.employeeId ? String(payload.employeeId) : undefined,
      departmentId: payload.departmentId ? String(payload.departmentId) : undefined,
      guideId: payload.guideId ? String(payload.guideId) : undefined,
    };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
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
 * Logs every 403 ACCESS_DENIED attempt to immutable audit_logs.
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

  const live = await getLiveUserAuth(tokenSession.userId);
  if (!live || !live.isActive) {
    await clearSessionCookie();
    return {
      error: NextResponse.json(
        { error: "Tài khoản đã bị vô hiệu hóa hoặc không tồn tại." },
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
    session: {
      userId: live.userId,
      email: live.email,
      fullName: live.fullName,
      role: live.role,
      employeeId: live.employeeId,
      departmentId: live.departmentId,
      guideId: live.guideId,
    },
    scope,
    departmentEmployeeIds,
    permissionMap: live.permissionMap,
  };
}
