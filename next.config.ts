import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server for the Cloud Run image (see Dockerfile).
  output: "standalone",
  // The dev server only trusts localhost. Allow 127.0.0.1 (headless browser
  // checks) and this PC's LAN address, so the laptop can open the dev server.
  allowedDevOrigins: ["127.0.0.1", "192.168.1.102"],
  cacheComponents: true,
  partialPrefetching: true,
  // No landing page: the app opens on the sample site, first step. The old
  // one-page editor URLs land on the first step of the same site.
  async redirects() {
    return [
      { source: "/", destination: "/sites/sample/photo", permanent: false },
      { source: "/new", destination: "/sites/new/photo", permanent: false },
      { source: "/sample", destination: "/sites/sample/photo", permanent: false },
      { source: "/sites/:id", destination: "/sites/:id/photo", permanent: false },
    ];
  },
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
