import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";

export const PASSWORD_RULE = "Mật khẩu cần 10–72 ký tự, có cả chữ và số.";

/** bcrypt only reads the first 72 bytes, so longer passwords are refused. */
export const newPasswordSchema = z
  .string()
  .min(10, PASSWORD_RULE)
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, PASSWORD_RULE)
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), PASSWORD_RULE);

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

let dummyHash: Promise<string> | undefined;

/** Takes the same time whether or not the account exists. */
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (hash) return bcrypt.compare(password, hash);
  dummyHash ??= hashPassword(crypto.randomUUID());
  await bcrypt.compare(password, await dummyHash);
  return false;
}
