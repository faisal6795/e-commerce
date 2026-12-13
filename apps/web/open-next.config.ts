import { defineCloudflareConfig } from "@opennextjs/cloudflare"
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache"
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache"

// Publish calls revalidateTag(`catalog:<store>`). On Workers that only works across isolates when the cache and the
// tag index live in shared storage, so: pages/data in R2, tag timestamps in D1.
export default defineCloudflareConfig({ incrementalCache: r2IncrementalCache, tagCache: d1NextTagCache })
