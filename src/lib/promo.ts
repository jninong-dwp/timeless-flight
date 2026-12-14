import type Stripe from "stripe";

export type PromotionCheck =
  | { ok: true; coupon: Stripe.Coupon }
  | { ok: false; error: string };

export function checkPromotion(
  promo: Stripe.PromotionCode,
  coupon: Stripe.Coupon | null
): PromotionCheck {
  if (!promo.active || !coupon || coupon.valid === false) {
    return { ok: false, error: "Coupon is invalid or inactive." };
  }

  const now = Date.now();
  const startsAt = Date.parse(promo.metadata?.starts_at || "");
  if (Number.isFinite(startsAt) && now < startsAt) {
    return { ok: false, error: "Coupon is not active yet." };
  }

  const expiresAtMs =
    typeof promo.expires_at === "number"
      ? promo.expires_at * 1000
      : Date.parse(promo.metadata?.expires_at || "");
  if (Number.isFinite(expiresAtMs) && now > expiresAtMs) {
    return { ok: false, error: "Coupon has expired." };
  }

  return { ok: true, coupon };
}
