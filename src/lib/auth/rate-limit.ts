import { prisma } from "@/lib/prisma";

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 8;

/**
 * Serverless-safe login rate limiter backed by PostgreSQL audit_logs.
 * Works consistently across all Vercel Serverless / Edge instances.
 */
export async function checkLoginRateLimit(
  email: string,
  ipAddress: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  try {
    const windowStart = new Date(Date.now() - WINDOW_MS);
    const failedCount = await prisma.auditLog.count({
      where: {
        action: "LOGIN_FAILED",
        createdAt: { gte: windowStart },
        OR: [{ ipAddress }, { entityId: email }],
      },
    });

    if (failedCount >= MAX_ATTEMPTS) {
      return { allowed: false, retryAfterSeconds: Math.ceil(WINDOW_MS / 1000) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
