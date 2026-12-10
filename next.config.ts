import type { NextConfig } from "next";

/**
 * Static export for GitHub Pages.
 * A project page is served from /<repo>, so set NEXT_PUBLIC_BASE_PATH=/WineMed
 * for the hosted build. Leave it empty for local preview at the root.
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath,
  assetPrefix: basePath || undefined,
  images: { unoptimized: true },
  // Allow the live-preview origin when running `next dev` behind a proxy.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
