// Build used on Vercel: generate Prisma client, create/upgrade tables, first-time data, then build Next.js.
// Needs env DATABASE_URL (added by the Neon integration) and SEED_PASSWORD (your admin password, set in Vercel).
import { execSync } from "node:child_process";

const run = (cmd, env = {}) => {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: "inherit", env: { ...process.env, ...env } });
};

if (!process.env.DATABASE_URL) {
  console.error("\nDATABASE_URL is not set. In Vercel: Storage -> Create Database -> Neon -> connect it to this project, then redeploy.");
  process.exit(1);
}
run("npx prisma generate");
// migrations need a direct (not pooled) connection; Neon provides it as DATABASE_URL_UNPOOLED
run("npx prisma migrate deploy", { DATABASE_URL: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
if (process.env.SEED_PASSWORD) run("npx tsx prisma/seed.ts");
else console.warn("\nSEED_PASSWORD is not set - skipping first-time data. Add it in Vercel -> Settings -> Environment Variables and redeploy to create the admin login.");
run("npx next build");
