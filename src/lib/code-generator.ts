import crypto from "crypto";

/**
 * Generates collision-resistant enterprise document codes
 * using 6-character cryptographic hex suffix (>16.7M combinations/month).
 */
export function generateCode(prefix: string): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `VH-${prefix}-${y}${m}-${suffix}`;
}
