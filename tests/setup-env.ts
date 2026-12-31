// Loads .env and points tests at the separate test database (never the main one).
import { readFileSync, existsSync } from "node:fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}
const cur = process.env.DATABASE_URL || "";
const url = process.env.TEST_DATABASE_URL || (/_test$/.test(cur.split("?")[0]) ? cur : cur.replace(/\/([^/?]+)(\?|$)/, "/$1_test$2"));
process.env.DATABASE_URL = url;
