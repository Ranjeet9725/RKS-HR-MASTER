// Prepares the TEST database (rks_hr_test only): applies migrations, then empties every table.
import { execSync } from "node:child_process";
import "./setup-env";

export default async function setup() {
  const url = process.env.DATABASE_URL || "";
  if (!/_test$/.test(url.split("?")[0])) throw new Error("Refusing to touch a non-test database");
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
  const { PrismaClient } = await import("@prisma/client");
  const p = new PrismaClient({ datasourceUrl: url });
  const tables = await p.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await p.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  await p.$disconnect();
}
