import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Credentials live in .env.
config({ path: ".env" });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: {
    // Session-mode pooler (port 5432) — used by `prisma migrate` / `db push`.
    // `prisma generate` (run during the Vercel build) never connects, so a missing URL must not break it;
    // migrate/seed still fail loudly against the placeholder if DIRECT_URL isn't set.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "postgresql://missing:missing@localhost:5432/missing",
  },
});
