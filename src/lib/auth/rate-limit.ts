import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 8;

export function buildRateLimitWhere(
  email: string,
  ipAddress: string,
  windowStart: Date
): Prisma.AuditLogWhereInput {
  const normalizedIp = ipAddress?.trim().toLowerCase();
  const hasRealIp =
    Boolean(normalizedIp) &&
    normalizedIp !== "unknown" &&
    normalizedIp !== "undefined";

  const conditions: Prisma.AuditLogWhereInput[] = [{ entityId: email }];
  if (hasRealIp) {
    conditions.push({ ipAddress: ipAddress.trim() });
  }

  return {
    action: "LOGIN_FAILED",
    createdAt: { gte: windowStart },
    OR: conditions,
  };
}

/**
 * Serverless-safe login rate limiter backed by PostgreSQL audit_logs.
 * Resolves BUG-11 (never groups "unknown" IP) & BUG-18 (structured error logging + fail-closed).
 */
export async function checkLoginRateLimit(
  email: string,
  ipAddress: string
): Promise<{ allowed: boolean; retryAfterSeconds: number; dbUnavailable?: boolean }> {
  try {
    const windowStart = new Date(Date.now() - WINDOW_MS);
    const where = buildRateLimitWhere(email, ipAddress, windowStart);
    const failedCount = await prisma.auditLog.count({ where });

    if (failedCount >= MAX_ATTEMPTS) {
      return { allowed: false, retryAfterSeconds: Math.ceil(WINDOW_MS / 1000) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (err) {
    // BUG-18: Structured log (no secrets/passwords) and fail-closed on security endpoint
    console.error(
      JSON.stringify({
        level: "error",
        component: "rate-limit",
        event: "RATE_LIMIT_DB_ERROR",
        message: err instanceof Error ? err.message : "Unknown database error",
        timestamp: new Date().toISOString(),
      })
    );
    return { allowed: false, retryAfterSeconds: 60, dbUnavailable: true };
  }
}
