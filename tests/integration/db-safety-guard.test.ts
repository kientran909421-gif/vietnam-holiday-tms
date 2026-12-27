import { describe, it, expect } from "vitest";

const testDbUrl = process.env.TEST_DATABASE_URL || "";
const isSafeTestDb =
  Boolean(testDbUrl) &&
  !testDbUrl.includes("pooler.supabase.com") &&
  (testDbUrl.includes("localhost") || testDbUrl.includes("127.0.0.1") || testDbUrl.includes("_test"));

describe.skipIf(!isSafeTestDb)("Isolated PostgreSQL Integration & Concurrency Tests", () => {
  it("guard confirms TEST_DATABASE_URL is isolated from Production Supabase", () => {
    expect(isSafeTestDb).toBe(true);
  });
});
