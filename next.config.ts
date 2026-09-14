import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    // A cached document can reference chunks removed by a later deployment.
    return ["/", "/coupons", "/how-it-works", "/privacy", "/disclosure"].map(source => ({
      source,
      headers: [{ key: "Cache-Control", value: "private, no-cache" }],
    }));
  },
};

export default nextConfig;
