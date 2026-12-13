import type { SavedAddressDto } from "@ecom/shared"
import { AddressBook } from "@/components/account/address-book"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { data } = await serverApi<{ addresses: SavedAddressDto[] }>("/account/addresses")
  return <AddressBook initial={data?.addresses ?? []} />
}
