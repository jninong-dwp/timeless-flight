import type Stripe from "stripe";

export function promotionWindowError(
  promo: Stripe.PromotionCode,
  coupon: Stripe.Coupon | null
): string | null {
  if (!promo.active || !coupon || coupon.valid === false) {
    return "Coupon is invalid or inactive.";
  }

  const now = Date.now();
  const startsAt = Date.parse(promo.metadata?.starts_at || "");
  if (Number.isFinite(startsAt) && now < startsAt) {
    return "Coupon is not active yet.";
  }

  const expiresAtMs =
    typeof promo.expires_at === "number"
      ? promo.expires_at * 1000
      : Date.parse(promo.metadata?.expires_at || "");
  if (Number.isFinite(expiresAtMs) && now > expiresAtMs) {
    return "Coupon has expired.";
  }

  return null;
}
