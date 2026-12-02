import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Lets phones/tablets on the same Wi-Fi or hotspot open the test server (npm run dev)
  allowedDevOrigins: ["172.20.10.*", "192.168.*.*", "10.*.*.*", "*.local"],
  poweredByHeader: false,
  experimental: {
    // Uploads are sent as base64 JSON: a 50 MB file is about 67 MB on the wire.
    middlewareClientMaxBodySize: "70mb",
  },
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
    {
      source: "/sw.js",
      headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
      ],
    },
  ],
};

export default nextConfig;
