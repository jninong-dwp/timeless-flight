import type { Metadata } from "next";
import { ListingsClient } from "@/components/listings-client";
import { staticPageMetadata } from "@/lib/listing-seo";
import { getSaleListings } from "@/lib/listings-service";
import { getSaleBanner } from "@/lib/sale";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const banner = await getSaleBanner();
  return staticPageMetadata({
    title: banner.title || "Christmas Sale",
    description: banner.body || "Shop marked-down watches from The Aviators Watch.",
    path: "/sale"
  });
}

export default async function SalePage() {
  const [banner, listings] = await Promise.all([getSaleBanner(), getSaleListings()]);

  return (
    <ListingsClient
      listings={listings}
      heading={banner.title || "Christmas Sale"}
      intro={
        listings.length === 0
          ? "No marked-down watches yet. Pieces appear here after they’re selected in admin."
          : banner.body
      }
    />
  );
}
