// Razorpay Checkout (modal). We use the `handler` callback, not `callback_url`: a cross-site POST back to our domain
// would not carry the SameSite=Lax session cookie.
type RzpOptions = {
  key: string; amount: number; currency: string; order_id: string; name: string
  prefill?: { name?: string; email?: string; contact?: string }
  handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void
  modal?: { ondismiss?: () => void }
}
declare global { interface Window { Razorpay?: new (o: RzpOptions) => { open(): void; on(e: string, cb: (r: { error?: { description?: string } }) => void): void } } }

let loading: Promise<boolean> | null = null
export function loadRazorpay(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true)
  loading ??= new Promise((resolve) => {
    const s = document.createElement("script")
    s.src = "https://checkout.razorpay.com/v1/checkout.js"
    s.onload = () => resolve(true)
    s.onerror = () => { loading = null; resolve(false) }
    document.body.appendChild(s)
  })
  return loading
}

export function openRazorpay(o: RzpOptions, onFailed: (msg: string) => void) {
  const rzp = new window.Razorpay!(o)
  rzp.on("payment.failed", (r) => onFailed(r.error?.description ?? "The payment failed. You have not been charged."))
  rzp.open()
}
