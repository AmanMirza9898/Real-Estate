import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A package-lock.json in a parent folder confuses Next's workspace-root detection.
  outputFileTracingRoot: process.cwd(),
  // Allow opening the dev server from a phone on the same Wi-Fi.
  allowedDevOrigins: ["192.168.1.6", "192.168.*.*"],
};

export default nextConfig;
