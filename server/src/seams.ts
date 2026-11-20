import type { AffiliateFeed, PaymentProvider } from "../../supabase/types.ts";

/** Not implemented. Do not wire a Stripe SDK in this slice. */
export function paymentProvider(): PaymentProvider | null {
  return null;
}

/** Not implemented. v1 has no affiliate client and does not fetch retailer photos. */
export function affiliateFeed(): AffiliateFeed | null {
  return null;
}
