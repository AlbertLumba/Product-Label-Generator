import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// Credentials live in .env.
config({ path: ".env" });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: {
    // Session-mode pooler (port 5432) — used by `prisma migrate` / `db push`.
    url: env("DIRECT_URL"),
  },
});
