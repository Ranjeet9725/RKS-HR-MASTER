import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "google-auth-library", "@prisma/client", "bcryptjs"],
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
};

export default nextConfig;
