"use client";

import { useEffect, useMemo, useState } from "react";
import { RemoteImage } from "@/components/remote-image";
import { listingSalePriceUsd, normalizeSalePercent } from "@/lib/listing-types";
import type { SaleBanner } from "@/lib/sale";

type SaleListingRow = {
  _id: string;
  name: string;
  brand: string;
  slug: string;
  priceUsd: number;
  salePercent: number;
  published: boolean;
  inStock: boolean;
  callForPricing: boolean;
  imageUrl: string;
};

export function SaleManager() {
  const [banner, setBanner] = useState<SaleBanner | null>(null);
  const [listings, setListings] = useState<SaleListingRow[]>([]);
  const [bulkPercent, setBulkPercent] = useState(30);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const response = await fetch("/api/admin/sale");
    const payload = await response.json();
    if (!response.ok) {
      setError(payload.error ?? "Failed to load sale.");
      return;
    }
    setBanner(payload.banner);
    setListings(payload.listings ?? []);
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return listings;
    return listings.filter((listing) =>
      [listing.name, listing.brand, listing.slug].join(" ").toLowerCase().includes(needle)
    );
  }, [listings, query]);

  const selectedCount = listings.filter((listing) => listing.salePercent > 0).length;

  const applyBulk = () => {
    const percent = normalizeSalePercent(bulkPercent);
    setListings((current) =>
      current.map((listing) =>
        listing.salePercent > 0 && !listing.callForPricing ? { ...listing, salePercent: percent } : listing
      )
    );
  };

  const save = async () => {
    if (!banner) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    const response = await fetch("/api/admin/sale", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        banner,
        items: listings.map((listing) => ({ id: listing._id, salePercent: listing.salePercent }))
      })
    });
    const payload = await response.json();
    setSaving(false);
    if (!response.ok) {
      setError(payload.error ?? "Failed to save sale.");
      return;
    }
    setStatus("Sale banner and markdowns saved.");
    await load();
  };

  if (!banner) {
    return <p className="text-sm text-[var(--muted)]">Loading sale...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="section-title">Christmas sale</h2>
        <p className="section-copy">
          Edit the homepage banner and choose which watches are marked down. The banner links to /sale.
        </p>
      </div>

      <div className="glass-card space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={banner.enabled}
            onChange={(event) => setBanner({ ...banner, enabled: event.target.checked })}
          />
          Show banner above Featured pieces
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          <input
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
            value={banner.eyebrow}
            onChange={(event) => setBanner({ ...banner, eyebrow: event.target.value })}
            placeholder="Eyebrow (Christmas Sale)"
          />
          <input
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
            value={banner.ctaLabel}
            onChange={(event) => setBanner({ ...banner, ctaLabel: event.target.value })}
            placeholder="Button label"
          />
          <input
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm md:col-span-2"
            value={banner.title}
            onChange={(event) => setBanner({ ...banner, title: event.target.value })}
            placeholder="Headline"
          />
          <textarea
            className="min-h-20 rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm md:col-span-2"
            value={banner.body}
            onChange={(event) => setBanner({ ...banner, body: event.target.value })}
            placeholder="Supporting copy"
          />
        </div>
      </div>

      <div className="glass-card space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h3 className="text-lg font-semibold">Marked-down watches</h3>
            <p className="text-sm text-[var(--muted)]">{selectedCount} watch{selectedCount === 1 ? "" : "es"} on sale.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-[var(--muted)]">
              Default %
              <input
                type="number"
                min={0}
                max={100}
                value={bulkPercent}
                onChange={(event) => setBulkPercent(Number(event.target.value))}
                className="mt-1 w-24 rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm text-white"
              />
            </label>
            <button type="button" className="btn-gradient-secondary text-sm" onClick={applyBulk}>
              Set on-sale watches to this %
            </button>
          </div>
        </div>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter by name, brand, or slug"
          className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
        />
        <div className="space-y-2">
          {filtered.map((listing) => {
            const onSale = listing.salePercent > 0 && !listing.callForPricing;
            return (
              <label key={listing._id} className="glass-card flex flex-wrap items-center gap-3 !p-3">
                <input
                  type="checkbox"
                  checked={onSale}
                  disabled={listing.callForPricing}
                  onChange={(event) =>
                    setListings((current) =>
                      current.map((row) =>
                        row._id === listing._id
                          ? { ...row, salePercent: event.target.checked ? normalizeSalePercent(bulkPercent || 30) : 0 }
                          : row
                      )
                    )
                  }
                />
                {listing.imageUrl ? (
                  <div className="relative h-12 w-12 overflow-hidden rounded-lg">
                    <RemoteImage src={listing.imageUrl} alt={listing.name} className="object-cover" sizes="48px" />
                  </div>
                ) : null}
                <div className="min-w-[180px] flex-1">
                  <p className="text-sm font-medium">{listing.name}</p>
                  <p className="text-xs text-[var(--muted)]">
                    {listing.brand} • ${listing.priceUsd.toLocaleString()}
                    {listing.published ? "" : " • Draft"}
                    {listing.callForPricing ? " • Call for pricing" : ""}
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={listing.callForPricing}
                  value={listing.salePercent}
                  onChange={(event) =>
                    setListings((current) =>
                      current.map((row) =>
                        row._id === listing._id
                          ? { ...row, salePercent: normalizeSalePercent(event.target.value) }
                          : row
                      )
                    )
                  }
                  className="w-20 rounded-xl border border-white/15 bg-transparent px-2 py-1.5 text-sm"
                  aria-label={`Sale percent for ${listing.name}`}
                />
                <p className="w-28 text-right text-sm">
                  {onSale
                    ? `$${listingSalePriceUsd(listing).toLocaleString()}`
                    : listing.callForPricing
                      ? "—"
                      : "Full price"}
                </p>
              </label>
            );
          })}
        </div>
      </div>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}
      {status ? <p className="text-sm text-[var(--brand-c)]">{status}</p> : null}
      <button type="button" onClick={() => void save()} disabled={saving} className="btn-gradient-primary text-sm">
        {saving ? "Saving..." : "Save sale"}
      </button>
    </div>
  );
}
