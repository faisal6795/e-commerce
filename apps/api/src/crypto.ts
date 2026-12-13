// PBKDF2-SHA256 via WebCrypto: native, so it fits the Workers free-plan CPU budget
// far better than a JS scrypt/argon2 implementation.
const ITER = 100_000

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

export async function verifyPassword(pw: string, stored: string) {
  const [, it, salt, hash] = stored.split("$")
  const got = new Uint8Array(await derive(pw, unb64(salt), Number(it)))
  const want = unb64(hash)
  let diff = got.length ^ want.length
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0)
  return diff === 0
}
