import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? new PrismaClient({ transactionOptions: { maxWait: 15000, timeout: 60000 } }); // hosted DBs (Neon) need more than the 5 s default
if (process.env.NODE_ENV !== "production") g.prisma = prisma;
