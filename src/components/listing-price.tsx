import {
  formatUsd,
  isCallForPricing,
  isOnSale,
  listingCartPriceUsd,
  listingSalePercent,
  type ShopListing
} from "@/lib/listing-types";

export function ListingPrice({
  listing,
  size = "card"
}: {
  listing: Pick<ShopListing, "priceUsd" | "salePercent" | "callForPricing">;
  size?: "card" | "detail";
}) {
  if (isCallForPricing(listing)) {
    return <p className={size === "detail" ? "text-2xl font-semibold" : "text-base font-semibold"}>Call for Pricing</p>;
  }

  if (!isOnSale(listing)) {
    return (
      <p className={size === "detail" ? "text-2xl font-semibold" : "text-base font-semibold"}>
        {formatUsd(listing.priceUsd)}
      </p>
    );
  }

  return (
    <div className="space-y-1">
      <p className={`font-semibold text-[var(--brand-c)] ${size === "detail" ? "text-2xl" : "text-base"}`}>
        {formatUsd(listingCartPriceUsd(listing))}
      </p>
      <p className={`text-[var(--muted)] ${size === "detail" ? "text-sm" : "text-xs"}`}>
        <span className="line-through">{formatUsd(listing.priceUsd)}</span>
        <span className="ml-2 text-amber-200">{listingSalePercent(listing)}% off</span>
      </p>
    </div>
  );
}
