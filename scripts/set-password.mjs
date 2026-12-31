// Set a user's password from the terminal (the password is typed by you, never stored in any file).
// Usage:  npm run set-password -- Ranjeet_admin_hr
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import readline from "node:readline";

const login = (process.argv[2] || "").trim();
if (!login) {
  console.log("Usage: npm run set-password -- <username or email>");
  process.exit(1);
}

function ask(q, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => rl.output.write(s.startsWith(q) ? s : s.replace(/[^\r\n]/g, "*"));
    rl.question(q, (a) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(a);
    });
  });
}

const prisma = new PrismaClient();
try {
  const user = await prisma.user.findFirst({ where: { OR: [{ email: login.toLowerCase() }, { username: { equals: login, mode: "insensitive" } }] } });
  if (!user) throw new Error(`No user with login ID "${login}"`);
  console.log(`User: ${user.name} (${user.role})`);
  const p1 = await ask("New password: ", true);
  if (p1.length < 8 || !/[A-Za-z]/.test(p1) || !/\d/.test(p1)) throw new Error("Password must be 8+ characters with letters and numbers");
  const p2 = await ask("Type it again: ", true);
  if (p1 !== p2) throw new Error("Passwords do not match");
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(p1, 10), mustChangePassword: false, active: true } });
  await prisma.auditLog.create({ data: { companyId: user.companyId, userId: user.id, action: "PASSWORD_SET_CLI", entity: "User", entityId: user.id } });
  console.log("Password updated. You can log in now.");
} catch (e) {
  console.error("Error:", e.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
