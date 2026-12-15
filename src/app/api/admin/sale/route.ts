import { NextResponse } from "next/server";
import { getSaleBanner, saveSaleBanner } from "@/lib/sale";
import { connectMongo } from "@/lib/mongodb";
import { normalizePublicImageUrl } from "@/lib/r2";
import { normalizeSalePercent } from "@/lib/listing-types";
import { Listing } from "@/models/Listing";

export async function GET() {
  try {
    await connectMongo();
    const [banner, listings] = await Promise.all([
      getSaleBanner(),
      Listing.find().sort({ createdAt: -1 }).lean()
    ]);
    return NextResponse.json({
      banner,
      listings: listings.map((listing) => ({
        _id: listing._id.toString(),
        name: listing.name,
        brand: listing.brand,
        slug: listing.slug,
        priceUsd: listing.priceUsd,
        salePercent: normalizeSalePercent(listing.salePercent),
        published: listing.published !== false,
        inStock: listing.inStock !== false,
        callForPricing: Boolean(listing.callForPricing) || Number(listing.priceUsd) <= 0,
        imageUrl: normalizePublicImageUrl(listing.imageUrl)
      }))
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load sale.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    await connectMongo();
    const body = await request.json();
    const banner = await saveSaleBanner(body.banner ?? {});
    const items = Array.isArray(body.items) ? body.items : [];
    for (const item of items) {
      const id = String(item.id || item._id || "").trim();
      if (!id) continue;
      await Listing.findByIdAndUpdate(id, {
        $set: { salePercent: normalizeSalePercent(item.salePercent) }
      });
    }
    return NextResponse.json({ ok: true, banner });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save sale.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
