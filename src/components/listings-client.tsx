"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ListingCard } from "@/components/listing-card";
import {
  catalogWatchBrands,
  listingCartPriceUsd,
  listingMatchesBrand,
  listingMatchesQuery,
  listingSection,
  type ListingCategory,
  type ShopListing
} from "@/lib/listing-types";

interface ListingsClientProps {
  listings: ShopListing[];
  heading?: string;
  intro?: string;
  presetSection?: ListingCategory;
  presetLimited?: boolean;
  initialQuery?: string;
  initialBrand?: string;
}

type SortKey = "featured" | "price-asc" | "price-desc" | "year-desc" | "name-asc";

function unique(values: Array<string | undefined>) {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))].sort();
}

export function ListingsClient(props: ListingsClientProps) {
  return (
    <Suspense fallback={<ListingsClientInner {...props} />}>
      <ListingsFromUrl {...props} />
    </Suspense>
  );
}

function ListingsFromUrl(props: ListingsClientProps) {
  const searchParams = useSearchParams();
  return (
    <ListingsClientInner
      {...props}
      initialQuery={searchParams.get("q")?.trim() || props.initialQuery || ""}
      initialBrand={searchParams.get("brand")?.trim() || props.initialBrand || "all"}
    />
  );
}

function ListingsClientInner({
  listings,
  heading = "Watches",
  intro,
  presetSection,
  presetLimited = false,
  initialQuery = "",
  initialBrand = "all"
}: ListingsClientProps) {
  const [query, setQuery] = useState(initialQuery);
  const [brandFilter, setBrandFilter] = useState(initialBrand || "all");
  const [collectionFilter, setCollectionFilter] = useState("all");
  const [availability, setAvailability] = useState<"all" | "in-stock" | "preorder">("all");
  const [sectionFilter, setSectionFilter] = useState<"all" | ListingCategory>(presetSection ?? "all");
  const [maxPrice, setMaxPrice] = useState("all");
  const [sortBy, setSortBy] = useState<SortKey>("featured");

  const brands = useMemo(() => catalogWatchBrands(listings.map((item) => item.brand)), [listings]);
  const collections = useMemo(() => unique(listings.map((item) => item.collection)), [listings]);
  const prices = listings.map((item) => listingCartPriceUsd(item));
  const highest = prices.length ? Math.max(...prices) : 0;
  const isSearching = query.trim().length > 0 || (brandFilter !== "all" && Boolean(brandFilter));

  useEffect(() => {
    setQuery(initialQuery);
    setBrandFilter(initialBrand || "all");
  }, [initialQuery, initialBrand]);

  const filtered = useMemo(() => {
    const cap = maxPrice === "all" ? Number.POSITIVE_INFINITY : Number(maxPrice);

    const results = listings.filter((listing) => {
      const matchesQuery = listingMatchesQuery(listing, query);
      const matchesBrand = listingMatchesBrand(listing, brandFilter);
      const matchesCollection = collectionFilter === "all" || listing.collection === collectionFilter;
      const section = listingSection(listing);
      const matchesSection = isSearching || sectionFilter === "all" || section === sectionFilter;
      const matchesLimited = isSearching || !presetLimited || Boolean(listing.limitedEdition);
      const matchesAvailability =
        availability === "all" ||
        (availability === "in-stock" && listing.inStock) ||
        (availability === "preorder" && !listing.inStock);
      const matchesPrice =
        maxPrice === "all" ||
        (listingCartPriceUsd(listing) > 0 && !listing.callForPricing && listingCartPriceUsd(listing) <= cap);
      return (
        matchesQuery &&
        matchesBrand &&
        matchesCollection &&
        matchesSection &&
        matchesLimited &&
        matchesAvailability &&
        matchesPrice
      );
    });

    const sorted = [...results];
    const priceAsc = (listing: ShopListing) =>
      listing.callForPricing || listingCartPriceUsd(listing) <= 0
        ? Number.POSITIVE_INFINITY
        : listingCartPriceUsd(listing);
    const priceDesc = (listing: ShopListing) =>
      listing.callForPricing || listingCartPriceUsd(listing) <= 0 ? -1 : listingCartPriceUsd(listing);
    if (sortBy === "price-asc") sorted.sort((a, b) => priceAsc(a) - priceAsc(b));
    if (sortBy === "price-desc") sorted.sort((a, b) => priceDesc(b) - priceDesc(a));
    if (sortBy === "year-desc") sorted.sort((a, b) => b.year - a.year);
    if (sortBy === "name-asc") sorted.sort((a, b) => a.name.localeCompare(b.name));
    return sorted;
  }, [listings, query, brandFilter, collectionFilter, availability, sectionFilter, maxPrice, sortBy, isSearching, presetLimited]);

  const selectClass = "w-full rounded-xl border border-white/15 bg-[#111a30] px-3 py-2 text-sm";
  const browseAllHref = brandFilter !== "all" ? `/listings?brand=${encodeURIComponent(brandFilter)}` : "/listings";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="section-title">{heading}</h1>
          {intro ? <p className="section-copy mt-2 max-w-3xl">{intro}</p> : null}
          <p className="mt-3 text-sm text-[var(--muted)]">
            {filtered.length.toLocaleString()} watch{filtered.length === 1 ? "" : "es"}
            {isSearching && (presetSection || presetLimited) ? " across the full catalog" : ""}
          </p>
        </div>
        <select
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value as SortKey)}
          className={`${selectClass} md:w-56`}
          aria-label="Sort watches"
        >
          <option value="featured">Featured</option>
          <option value="price-asc">Price: Low to high</option>
          <option value="price-desc">Price: High to low</option>
          <option value="year-desc">Year: Newest first</option>
          <option value="name-asc">Name: A–Z</option>
        </select>
      </div>

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="glass-card h-fit space-y-4 lg:sticky lg:top-24">
          <p className="text-xs uppercase tracking-[0.18em] text-[var(--brand-c)]">Filter</p>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search model, brand, ref"
            className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
            aria-label="Search watches"
          />
          {presetSection ? null : (
            <label className="block space-y-1 text-sm">
              <span className="text-[var(--muted)]">Category</span>
              <select
                value={sectionFilter}
                onChange={(event) => setSectionFilter(event.target.value as "all" | ListingCategory)}
                className={selectClass}
              >
                <option value="all">All watches</option>
                <option value="shop">Current selection</option>
                <option value="vintage">Vintage (20+ years)</option>
                <option value="project">Project watches</option>
              </select>
            </label>
          )}
          <label className="block space-y-1 text-sm">
            <span className="text-[var(--muted)]">Brand</span>
            <select value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)} className={selectClass}>
              <option value="all">All brands</option>
              {brands.map((brand) => (
                <option key={brand} value={brand}>
                  {brand}
                </option>
              ))}
            </select>
          </label>
          {collections.length > 0 ? (
            <label className="block space-y-1 text-sm">
              <span className="text-[var(--muted)]">Collection</span>
              <select
                value={collectionFilter}
                onChange={(event) => setCollectionFilter(event.target.value)}
                className={selectClass}
              >
                <option value="all">All collections</option>
                {collections.map((collection) => (
                  <option key={collection} value={collection}>
                    {collection}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="block space-y-1 text-sm">
            <span className="text-[var(--muted)]">Availability</span>
            <select
              value={availability}
              onChange={(event) => setAvailability(event.target.value as typeof availability)}
              className={selectClass}
            >
              <option value="all">In stock + pre-order</option>
              <option value="in-stock">In stock only</option>
              <option value="preorder">Pre-order / 3–4 weeks</option>
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-[var(--muted)]">Price</span>
            <select value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} className={selectClass}>
              <option value="all">Any price</option>
              <option value="2500">Under $2,500</option>
              <option value="4000">Under $4,000</option>
              <option value="6000">Under $6,000</option>
              <option value="10000">Under $10,000</option>
              {highest > 10000 ? <option value="20000">Under $20,000</option> : null}
            </select>
          </label>
        </aside>

        <div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((listing) => (
              <ListingCard key={listing.id} listing={listing} compact />
            ))}
          </div>
          {filtered.length === 0 ? (
            <p className="mt-6 text-sm text-[var(--muted)]">
              No watches match your filters.
              {brandFilter !== "all" || query.trim() ? (
                <>
                  {" "}
                  <Link href={browseAllHref} className="text-[var(--brand-a)]">
                    Browse all watches
                  </Link>
                  .
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
