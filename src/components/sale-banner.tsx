import Link from "next/link";
import type { SaleBanner as SaleBannerContent } from "@/lib/sale";

export function SaleBanner({ banner }: { banner: SaleBannerContent }) {
  if (!banner.enabled) return null;

  return (
    <Link
      href="/sale"
      className="block overflow-hidden rounded-2xl border border-amber-200/25 bg-[linear-gradient(120deg,rgba(127,29,29,0.72),rgba(24,41,79,0.88)_48%,rgba(180,83,9,0.45))] p-5 shadow-[0_16px_40px_rgba(0,0,0,0.28)] md:p-6"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <p className="text-xs uppercase tracking-[0.22em] text-amber-200">{banner.eyebrow}</p>
          <h2 className="text-2xl font-semibold leading-tight md:text-3xl">{banner.title}</h2>
          {banner.body ? <p className="max-w-2xl text-sm text-white/80">{banner.body}</p> : null}
        </div>
        <span className="btn-gradient-primary pointer-events-none w-fit text-sm">{banner.ctaLabel}</span>
      </div>
    </Link>
  );
}
