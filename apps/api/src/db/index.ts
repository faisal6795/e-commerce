import { drizzle } from "drizzle-orm/d1"
import * as schema from "./schema"

export const getDb = (d1: D1Database) => drizzle(d1, { schema })
export type Db = ReturnType<typeof getDb>
export { schema }

/** Drizzle wraps driver errors, so the SQLite message lives on `cause`. Walk the chain. */
export function isUniqueViolation(e: unknown) {
  for (let cur: unknown = e, depth = 0; cur && depth < 5; depth++) {
    if (String((cur as Error).message ?? cur).includes("UNIQUE constraint failed")) return true
    cur = (cur as { cause?: unknown }).cause
  }
  return false
}
