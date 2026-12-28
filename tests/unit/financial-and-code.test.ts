import { describe, it, expect } from "vitest";
import { sanitizeCsvCell } from "@/lib/csv";
import { generateCode, withUniqueCodeRetry } from "@/lib/code-generator";
import { buildRateLimitRules } from "@/lib/auth/rate-limit";
import { assertCurrencyRate, isExpired } from "@/lib/validation";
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

describe("BUG-11: Login rate limit rules", () => {
  const email = "user@vietnamholiday.vn";

  it("never groups requests with an unknown address together", () => {
    const rules = buildRateLimitRules(email, "unknown", new Date());
    expect(rules).toHaveLength(1);
    expect(rules[0].where.entityId).toBe(email);
    expect(rules[0].where.ipAddress).toBeUndefined();
  });

  it("locks the pair of account and address long before the whole account", () => {
    const [pair, address, account] = buildRateLimitRules(email, "203.113.152.1", new Date());
    expect(pair.where).toMatchObject({ entityId: email, ipAddress: "203.113.152.1" });
    expect(address.where.entityId).toBeUndefined();
    expect(account.where.ipAddress).toBeUndefined();
    expect(pair.max).toBeLessThan(account.max);
  });
});

describe("Dates and currency rules", () => {
  it("keeps a quotation valid for its whole last day in Vietnam", () => {
    const until = new Date("2026-12-28T00:00:00Z");
    expect(isExpired(until, new Date("2026-12-28T16:59:00Z"))).toBe(false);
    expect(isExpired(until, new Date("2026-12-28T17:01:00Z"))).toBe(true);
    expect(isExpired(null)).toBe(false);
  });

  it("requires rate 1 for VND and a real rate for other currencies", () => {
    expect(() => assertCurrencyRate("VND", 25000)).toThrow();
    expect(() => assertCurrencyRate("USD", 1)).toThrow();
    expect(() => assertCurrencyRate("USD", 25450)).not.toThrow();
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
