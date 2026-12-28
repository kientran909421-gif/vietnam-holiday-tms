import { vi } from "vitest";

// These tests write data. They run only against a database on this computer whose name contains
// "test", and they never fall back to DATABASE_URL, which can point at real data.
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to run the integration tests.");
const parsed = new URL(url);
if (!["localhost", "127.0.0.1"].includes(parsed.hostname) || !parsed.pathname.includes("test")) {
  throw new Error("TEST_DATABASE_URL must be a local database with 'test' in its name.");
}
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;

const jar = new Map<string, string>();
(globalThis as unknown as { testCookies: Map<string, string> }).testCookies = jar;

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
