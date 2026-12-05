import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev server only trusts localhost. Allow 127.0.0.1 (headless browser
  // checks) and this PC's LAN address, so the laptop can open the dev server.
  allowedDevOrigins: ["127.0.0.1", "192.168.1.102"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
