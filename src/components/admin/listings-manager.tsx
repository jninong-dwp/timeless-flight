"use client";

import { useEffect, useState } from "react";
import { RemoteImage } from "@/components/remote-image";
import { prepareListingImage } from "@/lib/listing-image-upload";
import { PLACEHOLDER_IMAGE, canonicalWatchBrand, isPlaceholderImage } from "@/lib/listing-types";

interface ListingRow {
  _id: string;
  slug: string;
  name: string;
  brand: string;
  referenceNumber: string;
  collection: string;
  condition: "New" | "Excellent" | "Very Good" | "Good" | "Fair";
  year: number;
  priceUsd: number;
  imageUrl: string;
  imageUrls: string[];
  description: string;
  published: boolean;
  category: "shop" | "vintage" | "project";
  inStock: boolean;
  availabilityNote: string;
  salePercent: number;
}

const emptyForm: Omit<ListingRow, "_id"> = {
  slug: "",
  name: "",
  brand: "",
  referenceNumber: "",
  collection: "",
  condition: "Excellent",
  year: new Date().getFullYear(),
  priceUsd: 0,
  imageUrl: "",
  imageUrls: [],
  description: "",
  published: true,
  category: "shop",
  inStock: true,
  availabilityNote: "",
  salePercent: 0
};

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function ListingsManager() {
  const [listings, setListings] = useState<ListingRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  const load = async () => {
    const response = await fetch("/api/admin/listings");
    const payload = await response.json();
    if (!response.ok) {
      setError(payload.error ?? "Failed to load listings.");
      return;
    }
    setListings(
      (payload.listings ?? []).map((listing: ListingRow & { imageUrls?: string[] }) => ({
        ...listing,
        imageUrls: Array.isArray(listing.imageUrls) ? listing.imageUrls : [],
        referenceNumber: listing.referenceNumber || "",
        collection: listing.collection || "",
        category: listing.category || "shop",
        inStock: listing.inStock !== false,
        availabilityNote: listing.availabilityNote || "",
        salePercent: Number(listing.salePercent) || 0
      }))
    );
  };

  useEffect(() => {
    void load();
  }, []);

  const uploadFiles = async (files: FileList | File[], role: "main" | "gallery" = "gallery") => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setUploading(true);
    setError(null);
    setUploadError(null);

    const uploadedUrls: string[] = [];
    const failures: string[] = [];
    try {
      for (const original of fileArray) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 90_000);
        try {
          const file = await prepareListingImage(original);
          const body = new FormData();
          body.append("file", file);
          const response = await fetch("/api/admin/uploads", {
            method: "POST",
            body,
            signal: controller.signal
          });
          const raw = await response.text();
          let payload: { url?: string; error?: string } = {};
          try {
            payload = raw ? (JSON.parse(raw) as { url?: string; error?: string }) : {};
          } catch {
            failures.push(`${original.name}: Upload failed (${response.status}).`);
            continue;
          }
          if (!response.ok || !payload.url) {
            failures.push(`${original.name}: ${payload.error ?? "Upload failed."}`);
            continue;
          }
          uploadedUrls.push(payload.url);
        } catch (error) {
          const aborted = error instanceof DOMException && error.name === "AbortError";
          failures.push(
            `${original.name}: ${
              aborted
                ? "Upload timed out. Try a smaller JPEG or PNG."
                : error instanceof Error
                  ? error.message
                  : "Network error while uploading."
            }`
          );
        } finally {
          window.clearTimeout(timeout);
        }
      }

      if (uploadedUrls.length > 0) {
        setForm((current) => {
          const replaceMain = role === "main" || isPlaceholderImage(current.imageUrl);
          if (!replaceMain) {
            return {
              ...current,
              imageUrls: [...current.imageUrls, ...uploadedUrls].filter((url) => url !== current.imageUrl)
            };
          }
          const [main, ...rest] = uploadedUrls;
          const extras = [
            ...(!isPlaceholderImage(current.imageUrl) && current.imageUrl && current.imageUrl !== main
              ? [current.imageUrl]
              : []),
            ...current.imageUrls,
            ...rest
          ].filter((url) => url && url !== main);
          return {
            ...current,
            imageUrl: main,
            imageUrls: [...new Set(extras)]
          };
        });
      }
    } finally {
      setUploading(false);
    }

    if (failures.length > 0) {
      const prefix =
        uploadedUrls.length > 0
          ? `${uploadedUrls.length} uploaded. Some failed: `
          : "Image upload failed: ";
      const message = `${prefix}${failures.join(" ")}`;
      setUploadError(message);
      setError(message);
    }
  };

  const makeMain = (url: string) => {
    setForm((current) => {
      if (current.imageUrl === url) return current;
      const others = [current.imageUrl, ...current.imageUrls].filter(Boolean).filter((item) => item !== url);
      return {
        ...current,
        imageUrl: url,
        imageUrls: others
      };
    });
  };

  const removeImage = (url: string) => {
    setForm((current) => {
      if (current.imageUrl === url) {
        const [nextMain, ...rest] = current.imageUrls;
        return {
          ...current,
          imageUrl: nextMain ?? "",
          imageUrls: rest
        };
      }
      return {
        ...current,
        imageUrls: current.imageUrls.filter((item) => item !== url)
      };
    });
  };

  const importCatalog = async () => {
    setImporting(true);
    setImportMessage(null);
    setError(null);
    const response = await fetch("/api/admin/listings/import-catalog", { method: "POST" });
    const payload = await response.json();
    setImporting(false);
    if (!response.ok) {
      setError(payload.error ?? "Catalog import failed.");
      return;
    }
    setImportMessage(`Imported ${payload.created} Breitling watches (${payload.skipped} already on the site).`);
    await load();
  };

  const importFile = async (file: File) => {
    setImporting(true);
    setImportMessage(null);
    setError(null);
    const body = new FormData();
    body.append("file", file);
    const response = await fetch("/api/admin/listings/import", { method: "POST", body });
    const payload = await response.json();
    setImporting(false);
    if (!response.ok) {
      setError(payload.error ?? "File import failed.");
      return;
    }
    setImportMessage(`Imported ${payload.created} listings from file (${payload.skipped} skipped).`);
    await load();
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setUploadError(null);

    if (!form.name || !form.slug || !form.brand) {
      setError("Name, slug, and brand are required.");
      setSaving(false);
      return;
    }

    const response = await fetch(editingId ? `/api/admin/listings/${editingId}` : "/api/admin/listings", {
      method: editingId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        brand: canonicalWatchBrand(form.brand),
        storefrontProductId: form.slug,
        imageUrl: form.imageUrl || PLACEHOLDER_IMAGE,
        imageUrls: form.imageUrls.filter((url) => url && url !== form.imageUrl && !isPlaceholderImage(url))
      })
    });
    const payload = await response.json();
    setSaving(false);

    if (!response.ok) {
      setError(payload.error ?? "Failed to save listing.");
      return;
    }

    setForm(emptyForm);
    setEditingId(null);
    setUploadError(null);
    await load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/admin/listings/${id}`, { method: "DELETE" });
    await load();
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setError(null);
    setUploadError(null);
  };

  const allImages = form.imageUrl ? [form.imageUrl, ...form.imageUrls] : [...form.imageUrls];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="section-title">Listings</h2>
        <p className="section-copy">
          Publish watches to the catalog, including out-of-stock pre-order pieces, vintage, and project watches.
        </p>
      </div>

      <div className="glass-card space-y-3">
        <p className="text-sm font-medium">Bulk upload</p>
        <p className="text-xs text-[var(--muted)]">
          Import the 79-watch Breitling catalog, or upload CSV/Excel with columns such as name/model, brand,
          reference number, price, year, category (shop/vintage/project), and inStock. Existing slugs are skipped.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-gradient-primary text-sm" disabled={importing} onClick={() => void importCatalog()}>
            {importing ? "Importing..." : "Import Breitling catalog"}
          </button>
          <label className="btn-gradient-secondary cursor-pointer text-sm">
            Upload CSV / Excel
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  void importFile(file);
                  event.target.value = "";
                }
              }}
            />
          </label>
        </div>
        {importMessage ? <p className="text-sm text-[var(--brand-c)]">{importMessage}</p> : null}
      </div>

      <div className="glass-card space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <input
            value={form.name}
            onChange={(event) => {
              const name = event.target.value;
              setForm((current) => ({
                ...current,
                name,
                slug: current.slug || slugify(name)
              }));
            }}
            placeholder="Watch name"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm md:col-span-2"
          />
          <input
            value={form.slug}
            onChange={(event) => setForm({ ...form, slug: slugify(event.target.value) })}
            placeholder="slug-for-url"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <input
            value={form.brand}
            onChange={(event) => setForm({ ...form, brand: event.target.value })}
            placeholder="Brand"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <input
            value={form.referenceNumber}
            onChange={(event) => setForm({ ...form, referenceNumber: event.target.value })}
            placeholder="Reference number"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <input
            value={form.collection}
            onChange={(event) => setForm({ ...form, collection: event.target.value })}
            placeholder="Collection (Navitimer, Chronomat…)"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <select
            value={form.condition}
            onChange={(event) => setForm({ ...form, condition: event.target.value as ListingRow["condition"] })}
            className="rounded-xl border border-white/15 bg-[#111a30] px-3 py-2 text-sm"
          >
            <option value="New">New</option>
            <option value="Excellent">Excellent</option>
            <option value="Very Good">Very Good</option>
            <option value="Good">Good</option>
            <option value="Fair">Fair</option>
          </select>
          <select
            value={form.category}
            onChange={(event) => setForm({ ...form, category: event.target.value as ListingRow["category"] })}
            className="rounded-xl border border-white/15 bg-[#111a30] px-3 py-2 text-sm"
          >
            <option value="shop">Shop</option>
            <option value="vintage">Vintage (20+ years)</option>
            <option value="project">Project watch</option>
          </select>
          <input
            type="number"
            value={form.year}
            onChange={(event) => setForm({ ...form, year: Number(event.target.value) })}
            placeholder="Year"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <input
            type="number"
            value={form.priceUsd}
            onChange={(event) => setForm({ ...form, priceUsd: Number(event.target.value) })}
            placeholder="Price USD"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <input
            type="number"
            min={0}
            max={100}
            value={form.salePercent}
            onChange={(event) => setForm({ ...form, salePercent: Number(event.target.value) || 0 })}
            placeholder="Sale % (0 = none)"
            className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(event) => setForm({ ...form, published: event.target.checked })}
            />
            Published
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.inStock}
              onChange={(event) =>
                setForm({
                  ...form,
                  inStock: event.target.checked,
                  availabilityNote: event.target.checked
                    ? ""
                    : form.availabilityNote || "Not in Stock — Estimated Delivery 3–4 Weeks"
                })
              }
            />
            In stock
          </label>
          {form.inStock ? null : (
            <input
              value={form.availabilityNote}
              onChange={(event) => setForm({ ...form, availabilityNote: event.target.value })}
              placeholder="Not in Stock — Estimated Delivery 3–4 Weeks"
              className="rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm md:col-span-2"
            />
          )}
        </div>

        <textarea
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
          placeholder="Description"
          rows={4}
          className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm"
        />

        <div className="rounded-xl border border-white/15 p-4">
          <p className="text-sm font-medium">Watch images</p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Use Main / thumbnail to replace the listing photo. Additional images appear in the gallery.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block text-[var(--muted)]">Main / thumbnail</span>
              <input
                type="file"
                accept="image/*,.heic,.heif,.jpg,.jpeg,.png,.webp,.gif"
                disabled={uploading}
                onChange={(event) => {
                  const files = event.target.files;
                  if (files?.length) {
                    void uploadFiles(files, "main");
                    event.target.value = "";
                  }
                }}
                className="text-sm"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-[var(--muted)]">Additional gallery images</span>
              <input
                type="file"
                accept="image/*,.heic,.heif,.jpg,.jpeg,.png,.webp,.gif"
                multiple
                disabled={uploading}
                onChange={(event) => {
                  const files = event.target.files;
                  if (files?.length) {
                    void uploadFiles(files, "gallery");
                    event.target.value = "";
                  }
                }}
                className="text-sm"
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">
            {uploading ? "Uploading..." : "Photos are compressed automatically before upload."}
          </p>
          {uploadError ? <p className="mt-2 text-sm text-red-300">{uploadError}</p> : null}

          {allImages.length > 0 ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
              {allImages.map((url, index) => {
                const isMain = url === form.imageUrl;
                return (
                  <div key={`${url}-${index}`} className="rounded-xl border border-white/10 p-2">
                    <div className="relative h-32 w-full overflow-hidden rounded-lg">
                      <RemoteImage
                        src={url}
                        alt={isMain ? "Main thumbnail" : `Additional ${index}`}
                        className="object-cover"
                        sizes="240px"
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[var(--muted)]">{isMain ? "Main / thumbnail" : "Additional"}</span>
                      <div className="flex gap-2">
                        {!isMain ? (
                          <button type="button" className="text-xs text-[var(--brand-a)]" onClick={() => makeMain(url)}>
                            Make main
                          </button>
                        ) : null}
                        <button type="button" className="text-xs text-red-300" onClick={() => removeImage(url)}>
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={save} disabled={saving || uploading} className="btn-gradient-primary text-sm">
            {saving ? "Saving..." : editingId ? "Update listing" : "Create listing"}
          </button>
          {editingId ? (
            <button type="button" onClick={resetForm} className="btn-gradient-secondary text-sm">
              Cancel edit
            </button>
          ) : null}
        </div>
      </div>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}

      <div className="space-y-3">
        {listings.map((listing) => (
          <div key={listing._id} className="glass-card flex flex-wrap items-center gap-4">
            {listing.imageUrl ? (
              <div className="relative h-16 w-16 overflow-hidden rounded-lg">
                <RemoteImage src={listing.imageUrl} alt={listing.name} className="object-cover" sizes="64px" />
              </div>
            ) : null}
            <div className="min-w-[220px] flex-1">
              <p className="font-medium">{listing.name}</p>
              <p className="text-sm text-[var(--muted)]">
                {listing.brand} • ${listing.priceUsd.toLocaleString()}
                {listing.salePercent > 0 ? ` • ${listing.salePercent}% off` : ""} • {listing.published ? "Published" : "Draft"}
                {listing.inStock ? " • In stock" : " • Pre-order"}
                {listing.category !== "shop" ? ` • ${listing.category}` : ""}
                {(listing.imageUrls?.length ?? 0) > 0 ? ` • ${1 + listing.imageUrls.length} images` : ""}
              </p>
              <p className="text-xs text-[var(--muted)]">/{listing.slug}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-gradient-secondary text-sm"
                onClick={() => {
                  setEditingId(listing._id);
                  setForm({
                    slug: listing.slug,
                    name: listing.name,
                    brand: listing.brand,
                    referenceNumber: listing.referenceNumber || "",
                    collection: listing.collection || "",
                    condition: listing.condition,
                    year: listing.year,
                    priceUsd: listing.priceUsd,
                    imageUrl: listing.imageUrl,
                    imageUrls: Array.isArray(listing.imageUrls) ? listing.imageUrls : [],
                    description: listing.description,
                    published: listing.published,
                    category: listing.category || "shop",
                    inStock: listing.inStock !== false,
                    availabilityNote: listing.availabilityNote || "",
                    salePercent: listing.salePercent || 0
                  });
                }}
              >
                Edit
              </button>
              <button type="button" className="text-sm text-red-300" onClick={() => remove(listing._id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
        {listings.length === 0 ? <p className="text-sm text-[var(--muted)]">No listings yet. Create your first watch above.</p> : null}
      </div>
    </div>
  );
}
