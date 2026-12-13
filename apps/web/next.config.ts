import path from "node:path"
import type { NextConfig } from "next"

const API_URL = process.env.API_URL ?? "http://localhost:8791"

const nextConfig: NextConfig = {
  // Monorepo: dependencies are hoisted to the repo root.
  turbopack: { root: path.join(import.meta.dirname, "../..") },
  transpilePackages: ["@ecom/shared"],
  // Same-origin API: the browser talks to /api/*, so session cookies stay first-party and need no CORS.
  // Baseline browser protections. (No script-src: Next's inline bootstrap and Razorpay Checkout would need nonces.)
  async headers() {
    const csp = ["frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'", "form-action 'self'"].join("; ")
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ]
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }]
  },
}

export default nextConfig
