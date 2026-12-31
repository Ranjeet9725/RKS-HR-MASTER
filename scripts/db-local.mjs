// Runs a local PostgreSQL 17 server (embedded-postgres) for development on port 5433.
// Data lives in ./.pgdata. Keep this window open while using the app. Ctrl+C to stop.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync, readFileSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env")) throw new Error("No .env found. Run `npm run setup` first.");
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}
loadEnv();

const pg = new EmbeddedPostgres({
  databaseDir: "./.pgdata",
  user: "rks",
  password: process.env.LOCAL_PG_PASSWORD,
  port: 5433,
  persistent: true,
  onLog: () => {},
});

const fresh = !existsSync("./.pgdata/PG_VERSION");
if (fresh) await pg.initialise();
await pg.start();
if (fresh) {
  await pg.createDatabase("rks_hr");
  await pg.createDatabase("rks_hr_test");
}
console.log("PostgreSQL running on localhost:5433 (databases rks_hr, rks_hr_test). Ctrl+C to stop.");

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
