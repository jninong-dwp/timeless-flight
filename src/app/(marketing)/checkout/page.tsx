"use client";

import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCart } from "@/components/cart-provider";
import {
  DEFAULT_INSURANCE_SETTINGS,
  DEFAULT_SHIPPING_RATES,
  isComplimentaryShipping,
  isPickupMethod,
  isUsZip,
  quoteInsurance,
  quoteShipping,
  type InsuranceSettings,
  type ShippingMethod,
  type ShippingRates
} from "@/lib/shipping";
import { DEFAULT_TAX_PERCENT, quoteWatchTax } from "@/lib/tax";

interface AppliedCoupon {
  code: string;
  discountAmount: number;
  percentOff?: number;
}

function CheckoutContent() {
  const searchParams = useSearchParams();
  const { items, subtotal, updateQuantity, removeItem, clearCart } = useCart();
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [referralEmail, setReferralEmail] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [shippingLine1, setShippingLine1] = useState("");
  const [shippingCity, setShippingCity] = useState("");
  const [shippingState, setShippingState] = useState("");
  const [shippingZip, setShippingZip] = useState("");
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>("ground");
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [shippingRates, setShippingRates] = useState<ShippingRates>(DEFAULT_SHIPPING_RATES);
  const [insuranceSettings, setInsuranceSettings] = useState<InsuranceSettings>(DEFAULT_INSURANCE_SETTINGS);
  const [taxPercent, setTaxPercent] = useState(DEFAULT_TAX_PERCENT);

  const discount = appliedCoupon?.discountAmount ?? 0;
  const complimentaryShipping = isComplimentaryShipping(appliedCoupon?.percentOff ?? 0);
  const pickup = isPickupMethod(shippingMethod);
  const shippingQuote = useMemo(
    () =>
      pickup || isUsZip(shippingZip)
        ? quoteShipping(shippingZip, shippingMethod, appliedCoupon?.percentOff ?? 0, shippingRates)
        : null,
    [pickup, shippingZip, shippingMethod, appliedCoupon?.percentOff, shippingRates]
  );
  const insuranceQuote = useMemo(
    () => quoteInsurance(subtotal, appliedCoupon?.percentOff ?? 0, insuranceSettings, shippingMethod),
    [subtotal, appliedCoupon?.percentOff, insuranceSettings, shippingMethod]
  );
  const shippingUsd = pickup || complimentaryShipping ? 0 : (shippingQuote?.amountUsd ?? 0);
  const insuranceUsd = pickup || complimentaryShipping ? 0 : insuranceQuote.amountUsd;
  const taxUsd = useMemo(
    () => quoteWatchTax(Math.max(0, subtotal - discount), taxPercent).amountUsd,
    [subtotal, discount, taxPercent]
  );
  const total = useMemo(
    () => Math.max(0, subtotal - discount) + shippingUsd + insuranceUsd + taxUsd,
    [subtotal, discount, shippingUsd, insuranceUsd, taxUsd]
  );

  useEffect(() => {
    if (searchParams.get("canceled") === "1") {
      setInfoMessage("Checkout canceled. Your cart is still here when you’re ready to continue.");
    }
  }, [searchParams]);

  useEffect(() => {
    const params = new URLSearchParams({
      method: shippingMethod,
      percentOff: String(appliedCoupon?.percentOff ?? 0),
      subtotal: String(subtotal),
      discount: String(discount),
      zip: shippingZip
    });
    const timer = window.setTimeout(() => {
      void fetch(`/api/checkout/shipping?${params.toString()}`)
        .then((response) => response.json())
        .then((payload) => {
          if (payload?.rates) setShippingRates(payload.rates);
          if (payload?.insuranceSettings) setInsuranceSettings(payload.insuranceSettings);
          if (typeof payload?.taxSettings?.percent === "number") {
            setTaxPercent(payload.taxSettings.percent);
          }
        })
        .catch(() => {
          // Fall back to default rates if the live quote cannot load.
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [shippingMethod, appliedCoupon?.percentOff, subtotal, discount, shippingZip]);

  // Soft-capture abandoned carts: save when email looks valid (no verification).
  useEffect(() => {
    const email = customerEmail.trim().toLowerCase();
    const looksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!looksValid || items.length === 0) return;

    const timer = window.setTimeout(() => {
      void fetch("/api/cart/abandon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          customerName: customerName.trim(),
          items
        })
      }).catch(() => {
        // Non-blocking; checkout should still work if save fails.
      });
    }, 800);

    return () => window.clearTimeout(timer);
  }, [customerEmail, customerName, items]);

  const applyCoupon = async () => {
    setErrorMessage(null);
    if (!couponInput.trim()) {
      setErrorMessage("Enter a coupon code before applying.");
      return;
    }

    setIsApplyingCoupon(true);
    try {
      const response = await fetch("/api/checkout/coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: couponInput.trim().toUpperCase(),
          cartTotal: subtotal
        })
      });
      const result = await response.json();
      if (!response.ok || !result.valid) {
        throw new Error(result.error ?? "Failed to validate coupon.");
      }
      setAppliedCoupon({
        code: result.code,
        discountAmount: Number(result.discountAmount) || 0,
        percentOff: typeof result.percentOff === "number" ? result.percentOff : undefined
      });
      setCouponInput(result.code);
      if (typeof result.message === "string" && result.message) {
        setInfoMessage(result.message);
      }
    } catch (error) {
      setAppliedCoupon(null);
      setErrorMessage(error instanceof Error ? error.message : "Failed to validate coupon.");
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput("");
    setErrorMessage(null);
  };

  const submitCheckout = async (event?: FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    if (items.length === 0) {
      setErrorMessage("Your cart is empty.");
      return;
    }
    if (!customerEmail || !customerName) {
      setErrorMessage("Name and email are required.");
      return;
    }
    if (!pickup) {
      if (!shippingLine1.trim() || !shippingCity.trim() || !/^[A-Za-z]{2}$/.test(shippingState.trim())) {
        setErrorMessage("Enter a US shipping address (street, city, and 2-letter state).");
        return;
      }
      if (!isUsZip(shippingZip)) {
        setErrorMessage("Enter a 5-digit US ZIP so we can quote shipping.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          customerEmail,
          customerName,
          referralEmail: referralEmail || undefined,
          couponCode: appliedCoupon?.code,
          shippingLine1: shippingLine1.trim(),
          shippingCity: shippingCity.trim(),
          shippingState: shippingState.trim().toUpperCase(),
          shippingZip,
          shippingMethod
        })
      });
      const payload = await response.json();
      if (!response.ok || !payload.url) {
        throw new Error(payload.error ?? "Failed to start Stripe checkout.");
      }
      clearCart();
      window.location.assign(payload.url as string);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Checkout failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="space-y-6">
      <h1 className="section-title">Checkout</h1>
      <p className="section-copy max-w-3xl">
        Review your cart and continue to secure Stripe payment. We ship inside the US from Frisco, TX, or you can pick up
        in Frisco. Sales tax is charged on the watch only — never on shipping or insurance. Percent coupons apply to the
        watch subtotal; a 100% code also covers shipping and insurance.
      </p>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="glass-card space-y-4">
          <h2 className="text-xl font-semibold">Cart items</h2>
          {items.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Your cart is empty. Add a watch from Listings.</p>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div key={item.productId} className="rounded-xl border border-white/15 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{item.name}</p>
                      <p className="text-sm text-[var(--muted)]">${item.price.toLocaleString()} each</p>
                    </div>
                    <button type="button" onClick={() => removeItem(item.productId)} className="text-sm text-red-300">
                      Remove
                    </button>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <label htmlFor={`qty-${item.productId}`} className="text-sm text-[var(--muted)]">
                      Qty
                    </label>
                    <input
                      id={`qty-${item.productId}`}
                      min={1}
                      type="number"
                      value={item.quantity}
                      onChange={(event) => updateQuantity(item.productId, Number(event.target.value))}
                      className="w-20 rounded-lg border border-white/20 bg-transparent px-2 py-1 text-sm"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="glass-card space-y-4">
          <h2 className="text-xl font-semibold">Customer details</h2>
          <input
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            placeholder="Full name"
            className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
          />
          <input
            value={customerEmail}
            onChange={(event) => setCustomerEmail(event.target.value)}
            placeholder="Email address"
            type="email"
            className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
          />
          <p className="text-xs text-[var(--muted)]">
            Entering your email saves this cart so we can follow up if checkout is interrupted. No verification required.
          </p>
          <input
            value={referralEmail}
            onChange={(event) => setReferralEmail(event.target.value)}
            placeholder="Referral email (optional)"
            type="email"
            className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
          />

          <div className="space-y-3 rounded-xl border border-white/15 p-3">
            <h3 className="text-sm font-medium">Fulfillment</h3>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Method</legend>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === "pickup"}
                  onChange={() => setShippingMethod("pickup")}
                  className="mt-1"
                />
                <span>Pickup in Frisco, TX — no shipping or insurance</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === "ground"}
                  onChange={() => setShippingMethod("ground")}
                  className="mt-1"
                />
                <span>
                  {`Insured ground — $${shippingRates.usUsd.toLocaleString()} US`}
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === "overnight"}
                  onChange={() => setShippingMethod("overnight")}
                  className="mt-1"
                />
                <span>Overnight insured — ${shippingRates.overnightUsd.toLocaleString()} US</span>
              </label>
            </fieldset>
            {pickup ? (
              <p className="text-xs text-[var(--muted)]">
                You will get a receipt by email. Call or reply to that email for the exact Frisco pickup address. Tax is
                still charged on the watch only.
              </p>
            ) : (
              <>
                <h4 className="text-sm font-medium">US shipping address</h4>
                <input
                  value={shippingLine1}
                  onChange={(event) => setShippingLine1(event.target.value)}
                  placeholder="Street address"
                  autoComplete="shipping address-line1"
                  className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
                />
                <div className="grid gap-2 sm:grid-cols-[1fr_5rem_6.5rem]">
                  <input
                    value={shippingCity}
                    onChange={(event) => setShippingCity(event.target.value)}
                    placeholder="City"
                    autoComplete="shipping address-level2"
                    className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
                  />
                  <input
                    value={shippingState}
                    onChange={(event) => setShippingState(event.target.value.toUpperCase().slice(0, 2))}
                    placeholder="TX"
                    autoComplete="shipping address-level1"
                    maxLength={2}
                    className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm uppercase outline-none ring-[var(--brand-a)] focus:ring-2"
                  />
                  <input
                    value={shippingZip}
                    onChange={(event) => setShippingZip(event.target.value.replace(/\D/g, "").slice(0, 5))}
                    placeholder="ZIP"
                    inputMode="numeric"
                    autoComplete="shipping postal-code"
                    className="w-full rounded-xl border border-white/15 bg-transparent px-3 py-2 text-sm outline-none ring-[var(--brand-a)] focus:ring-2"
                  />
                </div>
                {complimentaryShipping ? (
                  <p className="text-xs text-[var(--muted)]">100% coupon includes free shipping and insurance.</p>
                ) : shippingQuote ? (
                  <p className="text-xs text-[var(--muted)]">{shippingQuote.label}</p>
                ) : (
                  <p className="text-xs text-[var(--muted)]">Enter a ZIP to see the exact shipping fee.</p>
                )}
              </>
            )}
          </div>

          <div className="rounded-xl border border-white/15 p-3">
            <label htmlFor="coupon-code" className="mb-2 block text-sm font-medium">
              Coupon code
            </label>
            <div className="flex gap-2">
              <input
                id="coupon-code"
                value={couponInput}
                onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                placeholder="SAVE10"
                className="w-full rounded-lg border border-white/20 bg-transparent px-2 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={applyCoupon}
                disabled={isApplyingCoupon || items.length === 0}
                className="btn-gradient-secondary text-sm"
              >
                {isApplyingCoupon ? "Applying..." : "Apply"}
              </button>
            </div>
            {appliedCoupon ? (
              <button type="button" onClick={removeCoupon} className="mt-2 text-xs text-[var(--brand-c)]">
                Remove coupon ({appliedCoupon.code})
              </button>
            ) : null}
          </div>

          <div className="space-y-2 rounded-xl border border-white/15 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Subtotal</span>
              <span>${subtotal.toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">
                Discount{appliedCoupon?.percentOff ? ` (${appliedCoupon.percentOff}%)` : ""}
              </span>
              <span>- ${discount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Shipping</span>
              <span>
                {pickup || complimentaryShipping
                  ? "Free"
                  : shippingQuote
                    ? `$${shippingUsd.toLocaleString()}`
                    : "Enter ZIP"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Insurance</span>
              <span>
                {pickup
                  ? "Not required"
                  : complimentaryShipping || insuranceUsd > 0
                    ? complimentaryShipping
                      ? "Free"
                      : `$${insuranceUsd.toLocaleString()}`
                    : subtotal > 0
                      ? "Not required"
                      : "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">Tax ({taxPercent}%)</span>
              <span>${taxUsd.toLocaleString()}</span>
            </div>
            <div className="flex justify-between border-t border-white/15 pt-2 text-base font-semibold">
              <span>Total</span>
              <span>${total.toLocaleString()}</span>
            </div>
          </div>

          {infoMessage ? <p className="text-sm text-[var(--brand-c)]">{infoMessage}</p> : null}
          {errorMessage ? <p className="text-sm text-red-300">{errorMessage}</p> : null}

          <button
            type="button"
            onClick={() => void submitCheckout()}
            disabled={isSubmitting || items.length === 0}
            className="btn-gradient-primary w-full text-sm"
          >
            {isSubmitting ? "Redirecting to Stripe..." : "Pay securely with Stripe"}
          </button>
        </aside>
      </div>
    </section>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <section className="glass-panel space-y-4">
          <h1 className="section-title">Checkout</h1>
          <p className="section-copy">Loading cart…</p>
        </section>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}
