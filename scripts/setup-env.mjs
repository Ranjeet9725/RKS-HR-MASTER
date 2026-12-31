// Creates .env with freshly generated local/test secrets (only if .env does not exist yet).
// Nothing real is stored here: DB password, auth secret and demo login passwords are random test values.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

if (existsSync(".env")) {
  console.log(".env already exists - leaving it unchanged.");
  process.exit(0);
}
const rnd = (n = 12) => randomBytes(n).toString("base64url");
const dbPass = rnd(16);
let text = readFileSync(".env.example", "utf8");
const set = (k, v) => {
  const re = new RegExp(`^${k}=.*$`, "m");
  text = re.test(text) ? text.replace(re, `${k}=${v}`) : text + `\n${k}=${v}`;
};
set("LOCAL_PG_PASSWORD", dbPass);
set("DATABASE_URL", `"postgresql://rks:${dbPass}@localhost:5433/rks_hr?schema=public"`);
set("AUTH_SECRET", rnd(32));
set("SEED_PASSWORD", `Demo-${rnd(6)}`);
writeFileSync(".env", text);
console.log(".env created with generated local test secrets. Demo login password = SEED_PASSWORD in .env");
