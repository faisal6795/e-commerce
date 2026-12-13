"use client"

import { useState, type FormEvent } from "react"
import { addressSchema, type AddressInput } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

const FIELDS: { name: keyof AddressInput; label: string; autoComplete: string; type?: string; inputMode?: "numeric" | "tel"; half?: boolean }[] = [
  { name: "fullName", label: "Full name", autoComplete: "name" },
  { name: "phone", label: "Phone", autoComplete: "tel", type: "tel", inputMode: "tel" },
  { name: "line1", label: "Address", autoComplete: "address-line1" },
  { name: "line2", label: "Apartment, landmark (optional)", autoComplete: "address-line2" },
  { name: "city", label: "City", autoComplete: "address-level2", half: true },
  { name: "state", label: "State", autoComplete: "address-level1", half: true },
  { name: "postalCode", label: "PIN code", autoComplete: "postal-code", inputMode: "numeric", half: true },
]

export function AddressForm({ initial, saveLabel, initialSave, submitLabel = "Continue to review", onSubmit }: { initial: Partial<AddressInput>; saveLabel: string | null; initialSave: boolean; submitLabel?: string; onSubmit: (a: AddressInput, save: boolean) => void | Promise<void> }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, x ?? ""])))
  const [save, setSave] = useState(initialSave)
  const [errors, setErrors] = useState<Record<string, string>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const payload = Object.fromEntries(FIELDS.filter((f) => v[f.name] || f.name !== "line2").map((f) => [f.name, v[f.name] ?? ""]))
    const r = addressSchema.safeParse(payload)
    if (!r.success) {
      const next: Record<string, string> = {}
      for (const i of r.error.issues) next[String(i.path[0])] ||= i.message
      return setErrors(next)
    }
    setErrors({})
    onSubmit(r.data, save)
  }

  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <Field key={f.name} data-invalid={!!errors[f.name]} className={f.half ? "" : "sm:col-span-2"}>
              <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
              <Input id={f.name} name={f.name} type={f.type} inputMode={f.inputMode} autoComplete={f.autoComplete} aria-invalid={!!errors[f.name]} value={v[f.name] ?? ""} onChange={(e) => setV((s) => ({ ...s, [f.name]: e.target.value }))} />
              {errors[f.name] && <FieldError>{errors[f.name]}</FieldError>}
            </Field>
          ))}
        </div>
        {saveLabel && (
          <Field orientation="horizontal">
            <Checkbox id="save" checked={save} onCheckedChange={(c: boolean) => setSave(c)} />
            <FieldLabel htmlFor="save" className="font-normal">{saveLabel}</FieldLabel>
          </Field>
        )}
        <Button type="submit" size="lg">{submitLabel}</Button>
      </FieldGroup>
    </form>
  )
}
