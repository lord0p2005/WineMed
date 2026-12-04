import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the Arena/E2B live-preview origin when running `next dev` behind a proxy.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
