import { and, eq, gt, isNull } from "drizzle-orm"
import type { Db } from "../db"
import { schema } from "../db"
import { hmacHex, randomToken } from "../lib/tokens"

export type PrincipalType = "staff" | "customer"
export type TokenPurpose = "verify_email" | "reset_password" | "invite"

export const SESSION_TTL_MS: Record<PrincipalType, number> = { staff: 8 * 3600_000, customer: 30 * 86400_000 }
export const TOKEN_TTL_MS: Record<TokenPurpose, number> = { verify_email: 24 * 3600_000, reset_password: 3600_000, invite: 7 * 86400_000 }

export async function createSession(db: Db, secret: string, p: { type: PrincipalType; id: string; storeId: string | null }) {
  const token = randomToken()
  await db.insert(schema.sessions).values({
    tokenHash: await hmacHex(secret, token),
    principalType: p.type,
    principalId: p.id,
    storeId: p.storeId,
    expiresAt: Date.now() + SESSION_TTL_MS[p.type],
  })
  return token
}

export async function getSession(db: Db, secret: string, token: string, type: PrincipalType) {
  const [row] = await db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.tokenHash, await hmacHex(secret, token)), eq(schema.sessions.principalType, type), gt(schema.sessions.expiresAt, Date.now())))
    .limit(1)
  return row ?? null
}

export async function destroySession(db: Db, secret: string, token: string) {
  await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, await hmacHex(secret, token)))
}

/** Used after a password reset: signs the principal out everywhere. */
export async function destroyAllSessions(db: Db, type: PrincipalType, id: string) {
  await db.delete(schema.sessions).where(and(eq(schema.sessions.principalType, type), eq(schema.sessions.principalId, id)))
}

/** Statement form so callers can include it in a db.batch(). Returns the raw token to email. */
export async function prepareToken(db: Db, secret: string, purpose: TokenPurpose, type: PrincipalType, id: string) {
  const token = randomToken()
  const stmt = db.insert(schema.authTokens).values({
    tokenHash: await hmacHex(secret, token),
    purpose,
    principalType: type,
    principalId: id,
    expiresAt: Date.now() + TOKEN_TTL_MS[purpose],
  })
  return { token, stmt }
}

export async function issueToken(db: Db, secret: string, purpose: TokenPurpose, type: PrincipalType, id: string) {
  const { token, stmt } = await prepareToken(db, secret, purpose, type, id)
  await stmt
  return token
}

/** Single-use: the UPDATE only matches an unused, unexpired token, so two racing requests cannot both win. */
export async function consumeToken(db: Db, secret: string, raw: string, purpose: TokenPurpose, type: PrincipalType) {
  const [row] = await db
    .update(schema.authTokens)
    .set({ usedAt: Date.now() })
    .where(
      and(
        eq(schema.authTokens.tokenHash, await hmacHex(secret, raw)),
        eq(schema.authTokens.purpose, purpose),
        eq(schema.authTokens.principalType, type),
        isNull(schema.authTokens.usedAt),
        gt(schema.authTokens.expiresAt, Date.now()),
      ),
    )
    .returning({ principalId: schema.authTokens.principalId })
  return row?.principalId ?? null
}
