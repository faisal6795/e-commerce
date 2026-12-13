import path from "node:path"
import type { NextConfig } from "next"

const API_URL = process.env.API_URL ?? "http://localhost:8791"

const nextConfig: NextConfig = {
  // Monorepo: dependencies are hoisted to the repo root.
  turbopack: { root: path.join(import.meta.dirname, "../..") },
  transpilePackages: ["@ecom/shared"],
  // Same-origin API: the browser talks to /api/*, so session cookies stay first-party and need no CORS.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }]
  },
}

export default nextConfig
