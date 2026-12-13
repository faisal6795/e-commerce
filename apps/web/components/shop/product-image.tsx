import { ImageIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export const mediaUrl = (key: string) => `/api/media/${key}`

/** Product photo, or a neutral placeholder until the admin uploads one. */
export function ProductImage({ imageKey, alt, className, priority }: { imageKey: string | null; alt: string; className?: string; priority?: boolean }) {
  if (!imageKey) {
    return (
      <div className={cn("flex aspect-square items-center justify-center bg-muted text-muted-foreground", className)} role="img" aria-label={alt}>
        <ImageIcon className="size-8" aria-hidden />
      </div>
    )
  }
  // eslint-disable-next-line @next/next/no-img-element -- served from our own R2 route, already sized by the admin upload
  return <img src={mediaUrl(imageKey)} alt={alt} loading={priority ? "eager" : "lazy"} className={cn("aspect-square w-full object-cover", className)} />
}
