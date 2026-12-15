import { connectMongo } from "@/lib/mongodb";
import { getSetting, setSetting } from "@/models/AppSettings";

export type SaleBanner = {
  enabled: boolean;
  eyebrow: string;
  title: string;
  body: string;
  ctaLabel: string;
};

export const DEFAULT_SALE_BANNER: SaleBanner = {
  enabled: true,
  eyebrow: "Christmas Sale",
  title: "30% off selected watches",
  body: "Limited-time markdowns on pieces we’ve marked down for the holidays.",
  ctaLabel: "Shop the sale"
};

export function normalizeSaleBanner(value: Partial<SaleBanner> | null | undefined): SaleBanner {
  return {
    enabled: Boolean(value?.enabled),
    eyebrow: String(value?.eyebrow || DEFAULT_SALE_BANNER.eyebrow).trim() || DEFAULT_SALE_BANNER.eyebrow,
    title: String(value?.title || DEFAULT_SALE_BANNER.title).trim() || DEFAULT_SALE_BANNER.title,
    body: String(value?.body ?? DEFAULT_SALE_BANNER.body).trim(),
    ctaLabel: String(value?.ctaLabel || DEFAULT_SALE_BANNER.ctaLabel).trim() || DEFAULT_SALE_BANNER.ctaLabel
  };
}

export async function getSaleBanner(): Promise<SaleBanner> {
  try {
    await connectMongo();
    const stored = await getSetting<Partial<SaleBanner> | null>("saleBanner", null);
    if (!stored) return DEFAULT_SALE_BANNER;
    return normalizeSaleBanner(stored);
  } catch {
    return { ...DEFAULT_SALE_BANNER, enabled: false };
  }
}

export async function saveSaleBanner(value: Partial<SaleBanner>) {
  await connectMongo();
  const current = await getSaleBanner();
  const next = normalizeSaleBanner({
    ...current,
    ...value,
    enabled: value.enabled == null ? current.enabled : Boolean(value.enabled)
  });
  await setSetting("saleBanner", next);
  return next;
}
