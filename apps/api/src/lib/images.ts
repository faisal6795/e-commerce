/** Detects an image's real type from its first bytes. The client's Content-Type is never trusted. SVG is deliberately unsupported (script-capable, served from the shop's own origin). */
export function sniffImage(b: Uint8Array): { type: string; ext: string } | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0))
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" }
  if (b.length >= 8 && b[0] === 0x89 && at(1, "PNG") && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { type: "image/png", ext: "png" }
  if (b.length >= 12 && at(0, "RIFF") && at(8, "WEBP")) return { type: "image/webp", ext: "webp" }
  if (b.length >= 12 && at(4, "ftyp") && (at(8, "avif") || at(8, "avis"))) return { type: "image/avif", ext: "avif" }
  return null
}
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
