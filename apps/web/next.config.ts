import path from "node:path"
import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Monorepo: dependencies are hoisted to the repo root.
  turbopack: { root: path.join(import.meta.dirname, "../..") },
}

export default nextConfig
