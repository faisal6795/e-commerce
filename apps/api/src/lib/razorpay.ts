import type { Env } from "../env"
import { hmacHex, safeEqual } from "./tokens"

const BASE = "https://api.razorpay.com/v1"

export const razorpayConfigured = (env: Env) => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET)

const auth = (env: Env) => `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`

async function call<T>(env: Env, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { authorization: auth(env), "content-type": "application/json" } })
  if (!res.ok) throw new Error(`Razorpay ${res.status}`)
  return (await res.json()) as T
}

/** Amount is in paise. `receipt` is capped at 40 chars by Razorpay. */
export const createRazorpayOrder = (env: Env, amountPaise: number, receipt: string) =>
  call<{ id: string; amount: number; currency: string }>(env, "/orders", {
    method: "POST",
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40) }),
  })

export type RzpPayment = { id: string; order_id: string; amount: number; status: string; currency: string }
export const fetchRazorpayPayment = (env: Env, paymentId: string) => call<RzpPayment>(env, `/payments/${encodeURIComponent(paymentId)}`)

/** Checkout handler signature: HMAC_SHA256(`${order_id}|${payment_id}`, key_secret), hex. */
export async function verifyCheckoutSignature(env: Env, orderId: string, paymentId: string, signature: string) {
  if (!env.RAZORPAY_KEY_SECRET) return false
  return safeEqual(await hmacHex(env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`), signature)
}

/** Webhook signature: HMAC_SHA256(raw body, webhook secret), hex, from the X-Razorpay-Signature header. */
export async function verifyWebhookSignature(env: Env, rawBody: string, signature: string | undefined) {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false
  return safeEqual(await hmacHex(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature)
}
