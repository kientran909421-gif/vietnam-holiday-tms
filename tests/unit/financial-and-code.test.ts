import { describe, it, expect } from "vitest";
import { sanitizeCsvCell } from "@/lib/csv";
import { generateCode, withUniqueCodeRetry } from "@/lib/code-generator";
import { buildRateLimitWhere } from "@/lib/auth/rate-limit";
import { signSessionToken, verifySessionToken } from "@/lib/auth/jwt";
import { calculateQuotationPricing } from "@/lib/pricing/calculator";
import { computePaymentPayloadHash } from "@/lib/finance/idempotency";

describe("BUG-19: CSV Formula Injection Sanitizer", () => {
  it("neutralizes dangerous leading characters and control prefixes", () => {
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(sanitizeCsvCell("+1+1")).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell("-2+3")).toBe(`"'-2+3"`);
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
    expect(sanitizeCsvCell("  =HYPERLINK(\"http://evil\")")).toBe(
      `"'  =HYPERLINK(\"\"http://evil\"\")"`
    );
    expect(sanitizeCsvCell("\t=1+1")).toBe(`"'\t=1+1"`);
    expect(sanitizeCsvCell("\r=1+1")).toBe(`"'\r=1+1"`);
  });

  it("preserves safe UTF-8 text and valid numbers", () => {
    expect(sanitizeCsvCell("Hà Nội - Hạ Long 3N2Đ")).toBe(`"Hà Nội - Hạ Long 3N2Đ"`);
    expect(sanitizeCsvCell(235500000)).toBe("235500000");
    expect(sanitizeCsvCell(null)).toBe('""');
  });
});

describe("BUG-12: Code Generator & Bounded P2002 Retry", () => {
  it("generates 20,000 unique codes with zero collisions", () => {
    const codes = new Set(Array.from({ length: 20000 }, () => generateCode("BK")));
    expect(codes.size).toBe(20000);
    for (const sample of Array.from(codes).slice(0, 5)) {
      expect(sample).toMatch(/^VH-BK-\d{6}-[0-9A-F]{8}$/);
    }
  });

  it("retries bounded number of times on P2002 and succeeds", async () => {
    let attempts = 0;
    const result = await withUniqueCodeRetry(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw { code: "P2002", meta: { target: ["receipt_no"] } };
      }
      return "OK";
    }, { maxRetries: 5, targetField: "receipt_no" });

    expect(result).toBe("OK");
    expect(attempts).toBe(3);
  });

  it("throws clear error after exhausting maxRetries on P2002", async () => {
    await expect(
      withUniqueCodeRetry(
        async () => {
          throw { code: "P2002", meta: { target: ["code"] } };
        },
        { maxRetries: 3, targetField: "code" }
      )
    ).rejects.toThrow(/sau 3 lần thử/);
  });
});

describe("BUG-11: Rate Limit Unknown IP Guard", () => {
  it("omits ipAddress filter when IP is unknown (prevents global DoS)", () => {
    const where = buildRateLimitWhere("user@vietnamholiday.vn", "unknown", new Date());
    expect(where.OR).toEqual([{ entityId: "user@vietnamholiday.vn" }]);
  });

  it("includes ipAddress filter when a real IP is present", () => {
    const where = buildRateLimitWhere("user@vietnamholiday.vn", "203.113.152.1", new Date());
    expect(where.OR).toEqual([
      { entityId: "user@vietnamholiday.vn" },
      { ipAddress: "203.113.152.1" },
    ]);
  });
});

describe("BUG-04: Payment Idempotency Payload Hash", () => {
  it("produces identical SHA-256 hash for equivalent payloads and differs when amount changes", () => {
    const base = {
      bookingId: "00000000-0000-0000-0000-000000000001",
      paymentType: "DEPOSIT",
      paymentMethod: "BANK_TRANSFER",
      currencyCode: "usd",
      originalAmount: 1000,
      exchangeRate: 25450,
      bankFeeOriginal: 25,
      paymentDate: "2026-12-28",
    };
    const same = { ...base, currencyCode: "USD", originalAmount: 1000.0 };
    const diff = { ...base, originalAmount: 1500 };

    expect(computePaymentPayloadHash(base)).toBe(computePaymentPayloadHash(same));
    expect(computePaymentPayloadHash(base)).not.toBe(computePaymentPayloadHash(diff));
  });
});

describe("BUG-15: Edge-safe JWT Sign & Verify", () => {
  it("signs and verifies valid session token and rejects tampered tokens", async () => {
    const token = await signSessionToken({
      userId: "u-1",
      email: "admin@vietnamholiday.vn",
      fullName: "Admin",
      role: "SUPER_ADMIN",
    });
    const verified = await verifySessionToken(token);
    expect(verified?.userId).toBe("u-1");
    expect(verified?.role).toBe("SUPER_ADMIN");

    const invalid = await verifySessionToken(`${token}tampered`);
    expect(invalid).toBeNull();
  });
});

describe("Pricing Calculator Regression (FOC + Markup/Margin)", () => {
  it("computes FOC 15+1 USD Markup accurately", () => {
    const res = calculateQuotationPricing({
      items: [
        { costBasis: "PER_GROUP", quantity: 1, unitCostOriginal: 10000000, exchangeRate: 1 },
        { costBasis: "PER_PAX", quantity: 1, unitCostOriginal: 1000000, exchangeRate: 1 },
      ],
      payingPax: 15,
      focPax: 1,
      pricingMode: "MARKUP",
      targetProfitPercent: 20,
      quoteExchangeRate: 25000,
    });
    expect(res.totalPax).toBe(16);
    expect(res.totalCostVnd).toBe(26000000);
    expect(res.totalSellOriginal).toBe(1248);
    expect(res.sellPricePerPaxOriginal).toBe(83.2);
  });
});
