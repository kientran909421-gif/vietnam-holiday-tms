import { newPasswordSchema } from "../src/lib/auth/password";

export function readSeedPassword(name: "SEED_ADMIN_PASSWORD" | "SEED_DEMO_PASSWORD"): string {
  const parsed = newPasswordSchema.safeParse(process.env[name] ?? "");
  if (!parsed.success) {
    throw new Error(`Set ${name} before seeding. ${parsed.error.issues[0].message}`);
  }
  return parsed.data;
}

/** Sample data and sample accounts may only go into a database on this computer. */
export function assertDemoAllowed(): void {
  const host = new URL(process.env.DATABASE_URL ?? "postgresql://missing").hostname;
  if (!["localhost", "127.0.0.1"].includes(host)) {
    throw new Error("Demo data can only be seeded into a local database.");
  }
}
