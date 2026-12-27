import crypto from "crypto";

export interface PaymentHashInput {
  bookingId: string;
  paymentType: string;
  paymentMethod: string;
  currencyCode: string;
  originalAmount: number;
  exchangeRate: number;
  bankFeeOriginal: number;
  paymentDate: string;
}

/**
 * Computes a deterministic SHA-256 hash of a payment payload for Idempotency-Key verification (BUG-04).
 */
export function computePaymentPayloadHash(input: PaymentHashInput): string {
  const canonical = JSON.stringify({
    bookingId: input.bookingId,
    paymentType: input.paymentType,
    paymentMethod: input.paymentMethod,
    currencyCode: input.currencyCode.toUpperCase(),
    originalAmount: Number(input.originalAmount.toFixed(2)),
    exchangeRate: Number(input.exchangeRate.toFixed(6)),
    bankFeeOriginal: Number(input.bankFeeOriginal.toFixed(2)),
    paymentDate: input.paymentDate.slice(0, 10),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}
