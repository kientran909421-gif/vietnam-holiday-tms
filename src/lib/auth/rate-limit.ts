import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const WINDOW_MS = 15 * 60 * 1000;
/** One address guessing one account. */
const MAX_PER_ACCOUNT_AND_IP = 8;
/** One address guessing many accounts. */
const MAX_PER_IP = 40;
/** Many addresses guessing one account. High, so a stranger cannot easily lock someone out. */
const MAX_PER_ACCOUNT = 60;

export interface RateLimitRule {
  where: Prisma.AuditLogWhereInput;
  max: number;
}

export function buildRateLimitRules(
  email: string,
  ipAddress: string,
  windowStart: Date
): RateLimitRule[] {
  const ip = ipAddress.trim();
  const base = { action: "LOGIN_FAILED", createdAt: { gte: windowStart } };
  // Requests without a known address are never grouped together by address.
  if (!ip || ["unknown", "undefined"].includes(ip.toLowerCase())) {
    return [{ where: { ...base, entityId: email }, max: MAX_PER_ACCOUNT_AND_IP }];
  }
  return [
    { where: { ...base, entityId: email, ipAddress: ip }, max: MAX_PER_ACCOUNT_AND_IP },
    { where: { ...base, ipAddress: ip }, max: MAX_PER_IP },
    { where: { ...base, entityId: email }, max: MAX_PER_ACCOUNT },
  ];
}

/** Login rate limiter backed by audit_logs. Refuses logins when the database is down. */
export async function checkLoginRateLimit(
  email: string,
  ipAddress: string
): Promise<{ allowed: boolean; retryAfterSeconds: number; dbUnavailable?: boolean }> {
  try {
    const rules = buildRateLimitRules(email, ipAddress, new Date(Date.now() - WINDOW_MS));
    const counts = await Promise.all(
      rules.map((rule) => prisma.auditLog.count({ where: rule.where }))
    );
    return counts.some((count, i) => count >= rules[i].max)
      ? { allowed: false, retryAfterSeconds: WINDOW_MS / 1000 }
      : { allowed: true, retryAfterSeconds: 0 };
  } catch (err) {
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
