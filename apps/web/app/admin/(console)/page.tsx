import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"

export default function Page() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Welcome to your store admin</EmptyTitle>
        <EmptyDescription>Products, orders and pricing will appear here as they are built.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
