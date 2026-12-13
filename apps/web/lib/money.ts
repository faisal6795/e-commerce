/** Rupee <-> paise for form inputs. The API only ever sees integer paise. */
export const paiseToRupees = (p: number | null | undefined) => (p == null ? "" : p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2))
export function rupeesToPaise(s: string): number | null {
  const t = s.trim().replace(/,/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}
export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80)
