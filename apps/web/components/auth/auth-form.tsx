"use client"

import { useState, type FormEvent, type ReactNode } from "react"
import { CheckCircle2Icon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"

type Schema = { safeParse(v: unknown): { success: true } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }
export type FieldDef = { name: string; label: string; type?: string; autoComplete?: string; placeholder?: string; optional?: boolean }

/** One form for every auth screen: client validation with the shared schema, server errors mapped to fields. */
export function AuthForm({
  fields, schema, endpoint, method, initialValues, hidden, submitLabel, onSuccess, successNotice, footer,
}: {
  method?: string
  initialValues?: Record<string, string>
  fields: FieldDef[]
  schema: Schema
  endpoint: string
  hidden?: Record<string, string>
  submitLabel: string
  onSuccess?: (data: unknown) => void
  successNotice?: { title: string; description: string }
  footer?: ReactNode
}) {
  const [values, setValues] = useState<Record<string, string>>(initialValues ?? {})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState("")
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFormError("")
    const payload: Record<string, string> = { ...hidden }
    for (const f of fields) if (values[f.name] || !f.optional) payload[f.name] = values[f.name] ?? ""
    const parsed = schema.safeParse(payload)
    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const i of parsed.error.issues) next[String(i.path[0])] ||= i.message
      setErrors(next)
      return
    }
    setErrors({})
    setPending(true)
    const res = await api(endpoint, { method, body: payload })
    setPending(false)
    if (res.ok) {
      if (successNotice) setDone(true)
      else if (!initialValues) setValues({})
      onSuccess?.(res.data)
      return
    }
    setErrors(res.fields)
    if (!Object.keys(res.fields).length) setFormError(res.message)
  }

  if (done && successNotice) {
    return (
      <Alert>
        <CheckCircle2Icon />
        <AlertTitle>{successNotice.title}</AlertTitle>
        <AlertDescription>{successNotice.description}</AlertDescription>
      </Alert>
    )
  }

  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        {formError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}
        {fields.map((f) => (
          <Field key={f.name} data-invalid={!!errors[f.name]}>
            <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
            <Input
              id={f.name}
              name={f.name}
              type={f.type ?? "text"}
              autoComplete={f.autoComplete}
              placeholder={f.placeholder}
              aria-invalid={!!errors[f.name]}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
            />
            {errors[f.name] && <FieldError>{errors[f.name]}</FieldError>}
          </Field>
        ))}
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          {submitLabel}
        </Button>
        {footer}
      </FieldGroup>
    </form>
  )
}
