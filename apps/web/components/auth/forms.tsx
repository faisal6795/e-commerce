"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "@ecom/shared"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Spinner } from "@/components/ui/spinner"
import { api, safeNext } from "@/lib/api"
import { AuthForm } from "./auth-form"

const A = "underline underline-offset-4 hover:text-foreground"
const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-center text-sm text-muted-foreground">{children}</p>

/** Preserves ?next= across the login/register links so the checkout gate can return the buyer. */
function useNext() {
  const raw = useSearchParams().get("next")
  const next = safeNext(raw, "")
  return { next: next || "/", suffix: next ? `?next=${encodeURIComponent(next)}` : "" }
}

export function BuyerLogin() {
  const router = useRouter()
  const { next, suffix } = useNext()
  return (
    <AuthForm
      endpoint="/auth/login" schema={loginSchema} submitLabel="Sign in"
      fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }, { name: "password", label: "Password", type: "password", autoComplete: "current-password" }]}
      onSuccess={() => { router.push(next); router.refresh() }}
      footer={<><Hint><Link className={A} href="/forgot-password">Forgot your password?</Link></Hint><Hint>New here? <Link className={A} href={`/register${suffix}`}>Create an account</Link></Hint></>}
    />
  )
}

export function BuyerRegister() {
  const router = useRouter()
  const { next, suffix } = useNext()
  return (
    <AuthForm
      endpoint="/auth/register" schema={registerSchema} submitLabel="Create account"
      fields={[
        { name: "name", label: "Full name", autoComplete: "name" },
        { name: "email", label: "Email", type: "email", autoComplete: "email" },
        { name: "phone", label: "Phone (optional)", type: "tel", autoComplete: "tel", optional: true },
        { name: "password", label: "Password", type: "password", autoComplete: "new-password" },
      ]}
      onSuccess={() => { router.push(next); router.refresh() }}
      footer={<Hint>Already have an account? <Link className={A} href={`/login${suffix}`}>Sign in</Link></Hint>}
    />
  )
}

export function ForgotPassword({ endpoint, backHref }: { endpoint: string; backHref: string }) {
  return (
    <AuthForm
      endpoint={endpoint} schema={forgotPasswordSchema} submitLabel="Send reset link"
      fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]}
      successNotice={{ title: "Check your email", description: "If an account exists for that address, a reset link is on its way. It expires in 1 hour." }}
      footer={<Hint><Link className={A} href={backHref}>Back to sign in</Link></Hint>}
    />
  )
}

export function ResetPassword({ endpoint, token, doneHref, submitLabel = "Set new password" }: { endpoint: string; token: string; doneHref: string; submitLabel?: string }) {
  const router = useRouter()
  if (!token) return <Alert variant="destructive"><AlertDescription>This link is missing its token. Request a new one.</AlertDescription></Alert>
  return (
    <AuthForm
      endpoint={endpoint} schema={resetPasswordSchema} hidden={{ token }} submitLabel={submitLabel}
      fields={[{ name: "password", label: "New password", type: "password", autoComplete: "new-password" }]}
      onSuccess={() => router.push(`${doneHref}?reset=1`)}
    />
  )
}

export function StaffLogin() {
  const router = useRouter()
  return (
    <AuthForm
      endpoint="/staff/auth/login" schema={loginSchema} submitLabel="Sign in"
      fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }, { name: "password", label: "Password", type: "password", autoComplete: "current-password" }]}
      onSuccess={(d) => { router.push((d as { user: { role: string } }).user.role === "superadmin" ? "/superadmin" : "/admin"); router.refresh() }}
      footer={<Hint><Link className={A} href="/admin/forgot-password">Forgot your password?</Link></Hint>}
    />
  )
}

/** Consumes the one-time verification token on load. React strict mode double-runs effects, so guard with a ref. */
export function VerifyEmail({ token }: { token: string }) {
  const started = useRef(false)
  const [state, setState] = useState<"working" | "ok" | "error">(token ? "working" : "error")
  const [message, setMessage] = useState("This link is missing its token.")
  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    api("/auth/verify-email", { body: { token } }).then((r) => {
      if (r.ok) setState("ok")
      else { setMessage(r.message); setState("error") }
    })
  }, [token])
  if (state === "working") return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Verifying your email…</p>
  if (state === "ok") return <Alert><AlertDescription>Your email is verified. <Link className={A} href="/">Continue shopping</Link></AlertDescription></Alert>
  return <Alert variant="destructive"><AlertDescription>{message} <Link className={A} href="/login">Sign in</Link> to request a new link.</AlertDescription></Alert>
}
