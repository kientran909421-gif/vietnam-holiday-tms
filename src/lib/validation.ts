import { z } from "zod";
import { ApiError } from "@/lib/api-error";

/** ISO currency code, always stored in upper case. */
export const currencyCodeSchema = z
  .string()
  .trim()
  .length(3, "Mã tiền tệ phải có 3 ký tự")
  .transform((v) => v.toUpperCase());

/** Calendar date (YYYY-MM-DD, a trailing time part is ignored). */
export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/, "Ngày không hợp lệ")
  .transform((v) => v.slice(0, 10))
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Ngày không hợp lệ");

export function toDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Today's calendar date in Vietnam as UTC midnight, comparable with @db.Date columns. */
export function todayInVietnam(now = new Date()): Date {
  return toDate(new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10));
}

/** A "valid until" date still counts for the whole of that day in Vietnam. */
export function isExpired(validUntil: Date | null, now = new Date()): boolean {
  return validUntil !== null && validUntil < todayInVietnam(now);
}

export function assertCurrencyRate(currencyCode: string, exchangeRate: number, label = ""): void {
  if (currencyCode === "VND" && exchangeRate !== 1) {
    throw new ApiError(400, `Tỷ giá của đồng VND bắt buộc phải bằng 1${label ? ` (${label})` : ""}.`);
  }
  if (currencyCode !== "VND" && exchangeRate === 1) {
    throw new ApiError(400, `Vui lòng nhập tỷ giá ${currencyCode}/VND${label ? ` (${label})` : ""}.`);
  }
}

export function round2(value: number): number {
  return Number(value.toFixed(2));
}

export function parseBody<S extends z.ZodTypeAny>(
  schema: S,
  body: unknown,
  fallback = "Dữ liệu không hợp lệ."
): z.output<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message || fallback);
  return parsed.data;
}
