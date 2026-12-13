// PBKDF2-SHA256 via WebCrypto: native, so it fits the Workers free-plan CPU budget
// far better than a JS scrypt/argon2 implementation.
const ITER = 100_000
const MAX_ITER = 1_000_000

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function derive(pw: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"])
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256)
}

export async function hashPassword(pw: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await derive(pw, salt, ITER))}`
}

/** Returns false (never throws) for malformed or placeholder hashes such as "!" (pending invite). */
export async function verifyPassword(pw: string, stored: string) {
  try {
    const [scheme, it, salt, hash] = stored.split("$")
    const iter = Number(it)
    if (scheme !== "pbkdf2" || !salt || !hash || !Number.isInteger(iter) || iter < 1 || iter > MAX_ITER) return false
    const got = new Uint8Array(await derive(pw, unb64(salt), iter))
    const want = unb64(hash)
    let diff = got.length ^ want.length
    for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0)
    return diff === 0
  } catch {
    return false
  }
}

/** Verified against when an email is unknown, so unknown and wrong-password logins cost the same. */
export const DUMMY_HASH = "pbkdf2$100000$pL3E8YR7VVq/QYpaDymcYA==$dj6ZbvS7WYDYD9XIoWSYyYfXia14lST8/Xe2lMPEBHs="
