"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { changePasswordSchema, updateProfileSchema } from "@ecom/shared"
import { AuthForm } from "@/components/auth/auth-form"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { api } from "@/lib/api"

export function ProfileForms({ user }: { user: { name: string; email: string; phone: string | null; emailVerified: boolean } }) {
  const router = useRouter()
  const [sent, setSent] = useState(false)
  return (
    <div className="grid max-w-2xl gap-6">
      {!user.emailVerified && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>Your email address isn&apos;t verified yet.</span>
            <Button size="sm" variant="outline" disabled={sent} onClick={async () => { const r = await api("/auth/resend-verification", { body: {} }); if (r.ok) { setSent(true); toast.success("Verification email sent") } else toast.error(r.message) }}>{sent ? "Email sent" : "Resend verification email"}</Button>
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader><CardTitle>Your details</CardTitle><CardDescription>{user.email}</CardDescription></CardHeader>
        <CardContent>
          <AuthForm
            endpoint="/account/profile" method="PATCH" schema={updateProfileSchema} submitLabel="Save changes"
            initialValues={{ name: user.name, phone: user.phone ?? "" }}
            fields={[{ name: "name", label: "Full name", autoComplete: "name" }, { name: "phone", label: "Phone (optional)", type: "tel", autoComplete: "tel", optional: true }]}
            onSuccess={() => { toast.success("Profile updated"); router.refresh() }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Change password</CardTitle><CardDescription>You&apos;ll be signed out of your other devices.</CardDescription></CardHeader>
        <CardContent>
          <AuthForm
            endpoint="/account/change-password" schema={changePasswordSchema} submitLabel="Update password"
            fields={[{ name: "currentPassword", label: "Current password", type: "password", autoComplete: "current-password" }, { name: "newPassword", label: "New password", type: "password", autoComplete: "new-password" }]}
            successNotice={{ title: "Password updated", description: "Your password has been changed and other devices were signed out." }}
          />
        </CardContent>
      </Card>
    </div>
  )
}
