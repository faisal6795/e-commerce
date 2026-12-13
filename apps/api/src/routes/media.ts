import { Hono } from "hono"
import type { AppEnv } from "../env"

/** Serves product/category images from R2. Keys are `<storeId>/<random-file>`; the pattern blocks odd keys. */
export const media = new Hono<AppEnv>()

media.get("/:storeId/:file", async (c) => {
  const { storeId, file } = c.req.param()
  if (!/^[a-f0-9-]{36}$/.test(storeId) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(file)) return c.notFound()
  const obj = await c.env.IMAGES.get(`${storeId}/${file}`)
  if (!obj) return c.notFound()
  const headers = new Headers({ "cache-control": "public, max-age=31536000, immutable", etag: obj.httpEtag })
  obj.writeHttpMetadata(headers)
  return new Response(obj.body, { headers })
})
