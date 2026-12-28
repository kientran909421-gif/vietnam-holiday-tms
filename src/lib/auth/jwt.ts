import { SignJWT, jwtVerify } from "jose";
import type { RoleCode } from "@prisma/client";

export const SESSION_COOKIE_NAME = "vh_tms_session";

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  role: RoleCode;
  employeeId?: string;
  departmentId?: string;
  guideId?: string;
  /** Must equal users.session_version, otherwise the token has been revoked. */
  sessionVersion?: number;
}

/**
 * Pure Edge-compatible JWT helper (Resolves BUG-15).
 * Imports ZERO Node/Prisma/Audit dependencies so Next.js Edge Middleware stays lightweight.
 */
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
      sessionVersion: typeof payload.sessionVersion === "number" ? payload.sessionVersion : 0,
    };
  } catch {
    return null;
  }
}
