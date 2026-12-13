import { drizzle } from "drizzle-orm/d1"
import * as schema from "./schema"

export const getDb = (d1: D1Database) => drizzle(d1, { schema })
export type Db = ReturnType<typeof getDb>
export { schema }

/** Drizzle wraps driver errors, so the SQLite message lives on `cause`. Walk the chain. */
const hasMessage = (e: unknown, needle: string) => {
  for (let cur: unknown = e, depth = 0; cur && depth < 5; depth++) {
    if (String((cur as Error).message ?? cur).includes(needle)) return true
    cur = (cur as { cause?: unknown }).cause
  }
  return false
}
export const isUniqueViolation = (e: unknown) => hasMessage(e, "UNIQUE constraint failed")
/** Raised by the stock >= 0 CHECK when a reservation would oversell. */
export const isCheckViolation = (e: unknown) => hasMessage(e, "CHECK constraint failed")
export const isCouponExhausted = (e: unknown) => hasMessage(e, "coupon exhausted")
