import { NextResponse } from "next/server";
import { connectMongo } from "@/lib/mongodb";
import {
  isPickupMethod,
  isShippingMethod,
  isUsZip,
  normalizeUsZip,
  quoteInsurance,
  quoteShipping
} from "@/lib/shipping";
import { getInsuranceSettings, getShippingRates, getTaxSettings } from "@/lib/shipping-settings";
import { checkPromotion } from "@/lib/promo";
import { dollarsToCents, getSiteUrl, getStripe, isStripeConfigured } from "@/lib/stripe";
import { canAddToCart, listingCartPriceUsd } from "@/lib/listing-types";
import { getListingForCheckout } from "@/lib/listings-service";
import { quoteWatchTax } from "@/lib/tax";
import { AbandonedCart } from "@/models/AbandonedCart";
import { Order } from "@/models/Order";
import type Stripe from "stripe";

interface CheckoutItem {
  productId: string;
  listingId?: string;
  name: string;
  price: number;
  quantity: number;
}

async function resolvePromotionCode(stripe: Stripe, code: string) {
  const list = await stripe.promotionCodes.list({
    code: code.toUpperCase(),
    active: true,
    limit: 1,
    expand: ["data.promotion.coupon"]
  });
  const promo = list.data[0];
  if (!promo) return null;

  const coupon =
    typeof promo.promotion?.coupon === "object" && promo.promotion.coupon !== null
      ? promo.promotion.coupon
      : null;
  const checked = checkPromotion(promo, coupon);
  if (!checked.ok) return null;

  return { promo, coupon: checked.coupon };
}

function fulfillmentDisplayName(label: string, insuranceUsd: number, taxUsd: number) {
  const extras = [
    insuranceUsd > 0 ? "insurance" : "",
    taxUsd > 0 ? "tax" : ""
  ].filter(Boolean);
  return extras.length ? `${label} + ${extras.join(" + ")}` : label;
}

function estimateDiscountUsd(coupon: Stripe.Coupon, subtotalUsd: number) {
  if (typeof coupon.percent_off === "number" && coupon.percent_off > 0) {
    return Math.round(((subtotalUsd * coupon.percent_off) / 100) * 100) / 100;
  }
  if (typeof coupon.amount_off === "number" && coupon.amount_off > 0) {
    return Math.min(subtotalUsd, coupon.amount_off / 100);
  }
  return 0;
}

export async function POST(request: Request) {
  try {
    if (!isStripeConfigured()) {
      return NextResponse.json(
        { error: "Stripe is not configured. Set STRIPE_SECRET_KEY and NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY." },
        { status: 503 }
      );
    }

    const body = await request.json();
    const customerEmail = typeof body.customerEmail === "string" ? body.customerEmail.trim() : "";
    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const referralEmail = typeof body.referralEmail === "string" ? body.referralEmail.trim() : "";
    const couponCode = typeof body.couponCode === "string" ? body.couponCode.trim().toUpperCase() : "";
    const shippingLine1 = typeof body.shippingLine1 === "string" ? body.shippingLine1.trim() : "";
    const shippingCity = typeof body.shippingCity === "string" ? body.shippingCity.trim() : "";
    const shippingState =
      typeof body.shippingState === "string" ? body.shippingState.trim().toUpperCase() : "";
    const shippingPostalCode = normalizeUsZip(
      typeof body.shippingZip === "string" ? body.shippingZip : ""
    );
    const shippingMethodRaw = String(body.shippingMethod || "");
    const shippingMethod = isShippingMethod(shippingMethodRaw) ? shippingMethodRaw : "";
    const items = Array.isArray(body.items) ? (body.items as CheckoutItem[]) : [];

    if (!customerEmail || !customerName) {
      return NextResponse.json({ error: "Name and email are required." }, { status: 400 });
    }
    if (!shippingMethod) {
      return NextResponse.json({ error: "Choose pickup, ground, or overnight." }, { status: 400 });
    }
    const pickup = isPickupMethod(shippingMethod);
    if (
      !pickup &&
      (!shippingLine1 || !shippingCity || !/^[A-Z]{2}$/.test(shippingState) || !isUsZip(shippingPostalCode))
    ) {
      return NextResponse.json(
        { error: "US shipping address is required (street, city, 2-letter state, 5-digit ZIP)." },
        { status: 400 }
      );
    }
    if (items.length === 0) {
      return NextResponse.json({ error: "Cart is empty." }, { status: 400 });
    }

    const normalizedItems = [];
    for (const item of items) {
      const quantity = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const fallbackPrice = Number(item.price);
      if (!item.productId || !item.name || !Number.isFinite(fallbackPrice) || fallbackPrice < 0) {
        throw new Error("Each cart item needs productId, name, and a valid price.");
      }
      const listing = await getListingForCheckout(
        item.listingId ? String(item.listingId) : "",
        String(item.productId)
      );
      if (listing) {
        if (!canAddToCart(listing)) {
          throw new Error(`${listing.name} is not available for checkout.`);
        }
        normalizedItems.push({
          productId: listing.storefrontProductId || listing.slug,
          listingId: listing.id,
          name: listing.name,
          priceUsd: listingCartPriceUsd(listing),
          quantity
        });
        continue;
      }
      normalizedItems.push({
        productId: String(item.productId),
        listingId: item.listingId ? String(item.listingId) : "",
        name: String(item.name),
        priceUsd: fallbackPrice,
        quantity
      });
    }

    const subtotalUsd = normalizedItems.reduce((sum, item) => sum + item.priceUsd * item.quantity, 0);

    const stripe = getStripe();
    const siteUrl = getSiteUrl();

    let discountUsd = 0;
    let promotionCodeId: string | undefined;
    let percentOff = 0;

    if (couponCode) {
      const resolved = await resolvePromotionCode(stripe, couponCode);
      if (!resolved) {
        return NextResponse.json({ error: "Coupon is invalid or inactive." }, { status: 400 });
      }
      discountUsd = estimateDiscountUsd(resolved.coupon, subtotalUsd);
      promotionCodeId = resolved.promo.id;
      percentOff = resolved.coupon.percent_off ?? 0;
      if (discountUsd <= 0) {
        return NextResponse.json({ error: "Coupon has no usable discount." }, { status: 400 });
      }
    }

    const shippingRates = await getShippingRates();
    const insuranceSettings = await getInsuranceSettings();
    const taxSettings = await getTaxSettings();
    const shipping = quoteShipping(shippingPostalCode, shippingMethod, percentOff, shippingRates);
    const insurance = quoteInsurance(subtotalUsd, percentOff, insuranceSettings, shippingMethod);
    const merchandiseUsd = Math.max(0, Math.round((subtotalUsd - discountUsd) * 100) / 100);
    const tax = quoteWatchTax(merchandiseUsd, taxSettings.percent);
    const totalUsd = Math.round(
      (merchandiseUsd + shipping.amountUsd + insurance.amountUsd + tax.amountUsd) * 100
    ) / 100;
    // Stripe allows $0 when a 100% coupon applies; otherwise enforce the $0.50 floor.
    if (totalUsd > 0 && totalUsd < 0.5) {
      return NextResponse.json({ error: "Order total must be at least $0.50 for Stripe Checkout." }, { status: 400 });
    }

    const customer = await stripe.customers.create({
      email: customerEmail,
      name: customerName,
      ...(pickup
        ? {}
        : {
            address: {
              line1: shippingLine1,
              city: shippingCity,
              state: shippingState,
              postal_code: shippingPostalCode,
              country: "US"
            },
            shipping: {
              name: customerName,
              address: {
                line1: shippingLine1,
                city: shippingCity,
                state: shippingState,
                postal_code: shippingPostalCode,
                country: "US"
              }
            }
          })
    });

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: "payment",
      customer: customer.id,
      customer_update: pickup
        ? { address: "auto", name: "auto" }
        : { address: "auto", name: "auto", shipping: "auto" },
      client_reference_id: customerEmail,
      line_items: normalizedItems.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency: "usd",
          unit_amount: dollarsToCents(item.priceUsd),
          product_data: {
            name: item.name,
            metadata: {
              productId: item.productId,
              listingId: item.listingId
            }
          }
        }
      })),
      success_url: `${siteUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/checkout?canceled=1`,
      ...(pickup ? { billing_address_collection: "required" } : { shipping_address_collection: { allowed_countries: ["US"] } }),
      shipping_options: [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            display_name: fulfillmentDisplayName(shipping.label, insurance.amountUsd, tax.amountUsd),
            fixed_amount: {
              amount: dollarsToCents(shipping.amountUsd + insurance.amountUsd + tax.amountUsd),
              currency: "usd"
            },
            ...(pickup
              ? {}
              : {
                  delivery_estimate:
                    shippingMethod === "overnight"
                      ? {
                          minimum: { unit: "business_day", value: 1 },
                          maximum: { unit: "business_day", value: 1 }
                        }
                      : {
                          minimum: { unit: "business_day", value: 3 },
                          maximum: { unit: "business_day", value: 7 }
                        }
                })
          }
        }
      ],
      metadata: {
        customerName,
        customerEmail,
        referralEmail,
        couponCode,
        discountUsd: String(discountUsd),
        percentOff: String(percentOff),
        shippingUsd: String(shipping.amountUsd),
        insuranceUsd: String(insurance.amountUsd),
        taxUsd: String(tax.amountUsd),
        shippingMethod,
        shippingZone: shipping.zone,
        shippingZip: shippingPostalCode
      }
    };

    // $0 Checkout Sessions do not create a PaymentIntent.
    if (totalUsd > 0) {
      sessionParams.payment_intent_data = {
        receipt_email: customerEmail,
        metadata: {
          customerName,
          customerEmail,
          couponCode
        }
      };
    }

    if (promotionCodeId) {
      sessionParams.discounts = [{ promotion_code: promotionCodeId }];
    } else {
      sessionParams.allow_promotion_codes = true;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);
    if (!session.url) {
      return NextResponse.json({ error: "Stripe did not return a checkout URL." }, { status: 502 });
    }

    await connectMongo();
    await Order.create({
      stripeSessionId: session.id,
      customerEmail,
      customerName,
      referralEmail,
      couponCode,
      discountUsd,
      subtotalUsd,
      shippingUsd: shipping.amountUsd,
      insuranceUsd: insurance.amountUsd,
      insuranceLabel: insurance.label,
      taxUsd: tax.amountUsd,
      shippingMethod,
      shippingZone: shipping.zone,
      shippingLabel: shipping.label,
      shippingAddress: {
        line1: shippingLine1,
        city: shippingCity,
        state: shippingState,
        postalCode: shippingPostalCode,
        country: "US"
      },
      totalUsd,
      currency: "usd",
      status: "pending",
      items: normalizedItems
    });

    await AbandonedCart.findOneAndUpdate(
      { email: customerEmail.trim().toLowerCase(), status: "open" },
      {
        $set: {
          email: customerEmail.trim().toLowerCase(),
          customerName,
          items: normalizedItems,
          subtotalUsd,
          stripeSessionId: session.id,
          lastActivityAt: new Date()
        },
        $setOnInsert: { status: "open" }
      },
      { upsert: true }
    );

    return NextResponse.json({
      ok: true,
      sessionId: session.id,
      url: session.url
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create Stripe checkout.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
