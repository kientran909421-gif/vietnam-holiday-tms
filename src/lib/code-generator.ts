import crypto from "crypto";
import { Prisma } from "@prisma/client";

/**
 * Generates collision-resistant enterprise document codes (Resolves BUG-12).
 * Uses 8-character cryptographic hex (32-bit = 4.29B combinations/month)
 * combined with bounded P2002 retry helper.
 */
export function generateCode(prefix: string): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `VH-${prefix}-${y}${m}-${suffix}`;
}

export async function withUniqueCodeRetry<T>(
  operation: () => Promise<T>,
  options?: { maxRetries?: number; targetField?: string }
): Promise<T> {
  const maxRetries = Math.max(1, options?.maxRetries ?? 5);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const isUniqueViolation =
        (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ||
        (typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code?: unknown }).code === "P2002");

      if (!isUniqueViolation) throw error;

      // If a specific targetField is set, only retry if the conflict is on that field (not e.g. idempotency_key)
      if (options?.targetField) {
        const metaTarget =
          typeof error === "object" &&
          error !== null &&
          "meta" in error &&
          (error as { meta?: { target?: unknown } }).meta?.target;
        const targetStr = Array.isArray(metaTarget)
          ? metaTarget.join(",")
          : String(metaTarget ?? "");
        if (targetStr && !targetStr.includes(options.targetField)) {
          throw error;
        }
      }

      if (attempt === maxRetries) {
        throw new Error(
          `Không thể sinh mã chứng từ duy nhất sau ${maxRetries} lần thử (P2002 conflict).`
        );
      }
    }
  }

  throw new Error("Unexpected retry termination");
}
