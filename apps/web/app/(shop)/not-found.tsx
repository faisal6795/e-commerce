import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"

export default function NotFound() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>We couldn&apos;t find that page</EmptyTitle>
        <EmptyDescription>The product may have been removed, or the link is wrong.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent><Button render={<Link href="/products" />} nativeButton={false}>Browse all products</Button></EmptyContent>
    </Empty>
  )
}
