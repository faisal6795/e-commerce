"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { LockIcon } from "lucide-react"
import { toast } from "sonner"
import { formatINR, type AddressInput } from "@ecom/shared"
import { OrderSummary } from "@/components/shop/order-summary"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"
import { notifyCartChanged, useCart } from "@/lib/use-cart"
import { cn } from "@/lib/utils"
import { AddressForm } from "./address-form"
import { loadRazorpay, openRazorpay } from "./razorpay"

type Step = "address" | "review" | "pay"
type Saved = { step: Step; address: AddressInput | null; save: boolean }
type Me = { user: { name: string; email: string } | null }
type Saved1 = { id: string; label: string | null; fullName: string; phone: string; line1: string; line2: string | null; city: string; state: string; postalCode: string; isDefault: boolean }
type Created = { orderId: string; razorpayOrderId: string; keyId: string; amountPaise: number; email: string; name: string; phone: string }

const KEY = "checkout:v1" // address lives only in this tab's sessionStorage, so it survives the login detour but not the browser
const STEPS: [Step, string][] = [["address", "Address"], ["review", "Review"], ["pay", "Payment"]]

export function CheckoutFlow() {
  const router = useRouter()
  const { cart, refresh } = useCart()
  const [me, setMe] = useState<Me["user"] | undefined>(undefined)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState("")
  const [book, setBook] = useState<Saved1[]>([])

  useEffect(() => {
    const raw = sessionStorage.getItem(KEY)
    setSaved(raw ? (JSON.parse(raw) as Saved) : { step: "address", address: null, save: false })
    api<Me>("/auth/me").then((r) => {
      setMe(r.ok ? r.data.user : null)
      if (r.ok && r.data.user) api<{ addresses: Saved1[] }>("/account/addresses").then((a) => a.ok && setBook(a.data.addresses))
    })
  }, [])
  const update = (patch: Partial<Saved>) => setSaved((s) => { const n = { ...s!, ...patch }; sessionStorage.setItem(KEY, JSON.stringify(n)); return n })

  if (!cart || !saved || me === undefined) return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-40" /><Skeleton className="h-64 w-full" /></div>
  if (cart.lines.length === 0) return <Alert><AlertDescription>Your cart is empty. <Link className="underline underline-offset-4" href="/products">Keep shopping</Link></AlertDescription></Alert>
  if (cart.hasIssues) return <Alert variant="destructive"><AlertTitle>Some items changed</AlertTitle><AlertDescription>Please <Link className="underline underline-offset-4" href="/cart">review your cart</Link> before checking out.</AlertDescription></Alert>

  const step: Step = saved.step === "address" || !saved.address ? "address" : saved.step
  const address = saved.address

  async function pay() {
    if (!address) return
    setError(""); setPaying(true)
    const r = await api<Created>("/checkout/orders", { body: { address, saveAddress: saved!.save } })
    if (!r.ok) {
      setPaying(false)
      if (r.status === 401) { setMe(null); return }
      setError(r.message)
      if (r.code === "cart_issues" || r.code === "out_of_stock") void refresh()
      return
    }
    const o = r.data
    if (!(await loadRazorpay())) { setPaying(false); return setError("Could not load the payment window. Check your connection and try again.") }
    openRazorpay(
      {
        key: o.keyId, amount: o.amountPaise, currency: "INR", order_id: o.razorpayOrderId, name: document.title.split("|").pop()?.trim() || "Checkout",
        prefill: { name: o.name, email: o.email, contact: o.phone },
        handler: async (res) => {
          await api(`/checkout/orders/${o.orderId}/verify`, { body: res }) // the webhook also confirms; the confirmation page waits for whichever lands first
          sessionStorage.removeItem(KEY); notifyCartChanged()
          router.push(`/checkout/confirmation/${o.orderId}`)
        },
        modal: { ondismiss: () => { setPaying(false); toast.message("Payment not completed. Your items are held for a short while.") } },
      },
      (msg) => { setPaying(false); setError(msg) },
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Checkout</h1>
      <ol className="flex gap-2 text-sm" aria-label="Checkout steps">
        {STEPS.map(([s, label], i) => (
          <li key={s} aria-current={s === step ? "step" : undefined} className={cn("flex items-center gap-2 rounded-full border px-3 py-1", s === step ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
            <span className="tabular-nums">{i + 1}</span>{label}
          </li>
        ))}
      </ol>

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div>
          {step === "address" && (
            <Card>
              <CardHeader><CardTitle>Delivery address</CardTitle><CardDescription>Where should we send your order?</CardDescription></CardHeader>
              {book.length > 0 && (
                <CardContent className="flex flex-col gap-2">
                  <p className="text-sm font-medium">Your saved addresses</p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {book.map((a) => (
                      <li key={a.id}>
                        <button type="button" className="flex h-full w-full flex-col gap-1 rounded-lg border p-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                          onClick={() => update({ address: { fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2 ?? undefined, city: a.city, state: a.state, postalCode: a.postalCode }, save: false, step: "review" })}>
                          <span className="font-medium">{a.fullName}{a.isDefault ? " · Default" : ""}</span>
                          <span className="text-muted-foreground">{a.line1}, {a.city} {a.postalCode}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="pt-2 text-sm font-medium">Or use a new address</p>
                </CardContent>
              )}
              <CardContent><AddressForm initial={address ?? {}} saveLabel={me ? "Save this address to my account" : "Save this address once I sign in"} initialSave={saved.save} onSubmit={(a, save) => update({ address: a, save, step: "review" })} /></CardContent>
            </Card>
          )}

          {step !== "address" && address && (
            <div className="flex flex-col gap-4">
              <Card>
                <CardHeader>
                  <CardTitle>Deliver to</CardTitle>
                  <CardDescription>{address.fullName} · {address.phone}<br />{address.line1}{address.line2 ? `, ${address.line2}` : ""}, {address.city}, {address.state} {address.postalCode}</CardDescription>
                </CardHeader>
                {step === "review" && <CardContent><Button variant="outline" size="sm" onClick={() => update({ step: "address" })}>Change address</Button></CardContent>}
              </Card>

              {step === "review" && (
                <Card>
                  <CardHeader><CardTitle>Review your order</CardTitle><CardDescription>{cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}. Shipping: {cart.totals.shippingPaise === 0 ? "Free" : formatINR(cart.totals.shippingPaise)}.</CardDescription></CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <ul className="flex flex-col divide-y text-sm">
                      {cart.lines.map((l) => <li key={l.variantId} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{l.title} × {l.quantity}</span><span className="tabular-nums">{formatINR(l.unitPricePaise * l.quantity)}</span></li>)}
                    </ul>
                    <Button size="lg" onClick={() => update({ step: "pay" })}>Continue to payment</Button>
                  </CardContent>
                </Card>
              )}

              {step === "pay" && !me && (
                <Card>
                  <CardHeader><CardTitle>Sign in to pay</CardTitle><CardDescription>Your cart and address are saved. Sign in or create an account to place your order and track it later.</CardDescription></CardHeader>
                  <CardContent className="flex flex-wrap gap-3">
                    <Button render={<Link href="/login?next=/checkout" />} nativeButton={false}>Sign in</Button>
                    <Button variant="outline" render={<Link href="/register?next=/checkout" />} nativeButton={false}>Create account</Button>
                  </CardContent>
                </Card>
              )}

              {step === "pay" && me && (
                <Card>
                  <CardHeader><CardTitle>Payment</CardTitle><CardDescription>Pay securely with UPI, cards or netbanking. Signed in as {me.email}.</CardDescription></CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
                    <Button size="lg" disabled={paying} onClick={pay}>
                      {paying ? <Spinner data-icon="inline-start" /> : <LockIcon data-icon="inline-start" />}
                      Pay {formatINR(cart.totals.totalPaise)}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => update({ step: "review" })}>Back to review</Button>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>
        <Card className="h-fit"><CardHeader><CardTitle>Order summary</CardTitle></CardHeader><CardContent><OrderSummary totals={cart.totals} /></CardContent></Card>
      </div>
    </div>
  )
}
