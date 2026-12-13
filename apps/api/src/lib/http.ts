import { zValidator } from "@hono/zod-validator"
import type { Context } from "hono"
import type { ZodType } from "zod"
import type { AppEnv } from "../env"

export const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502 | 503, code: string, message: string) =>
  c.json({ error: { code, message } }, status)

/** JSON body validator with a uniform error shape. */
export const body = <T extends ZodType>(schema: T) =>
  zValidator("json", schema, (result, c) => {
    if (!result.success) {
      return c.json(
        { error: { code: "invalid_input", message: "Please check the highlighted fields", issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } },
        400,
      )
    }
  })

export const clientIp = (c: Context<AppEnv>) => c.req.header("cf-connecting-ip") ?? "local"
