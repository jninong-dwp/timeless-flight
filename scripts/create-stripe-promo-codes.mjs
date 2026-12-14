/**
 * Creates Stripe percent-off promotion codes as AVIATOR{percent}{4 letters}.
 * Usage:
 *   node --env-file=.env.local scripts/create-stripe-promo-codes.mjs
 *   node --env-file=.env.local scripts/create-stripe-promo-codes.mjs 100
 *   node --env-file=.env.local scripts/create-stripe-promo-codes.mjs --replace 25 20 15 10 5 100
 *   node --env-file=.env.local scripts/create-stripe-promo-codes.mjs --starts-at=2026-12-12T00:00:00-06:00 --expires-at=2027-01-05T23:59:59-06:00 30
 *
 * --replace deactivates previously saved promotion codes in stripe-promo-codes.local.json
 * --starts-at / --expires-at are ISO timestamps (store timezone America/Chicago).
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import Stripe from "stripe";

const DEFAULT_PERCENTS = [25, 20, 15, 10, 5];
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

function makeAviatorCode(percent) {
  const bytes = randomBytes(4);
  let suffix = "";
  for (let i = 0; i < 4; i += 1) {
    suffix += LETTERS[bytes[i] % LETTERS.length];
  }
  return `AVIATOR${percent}${suffix}`;
}

function parseTimestamp(flag, raw) {
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${flag} must be a valid ISO timestamp.`);
  }
  return parsed;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const replace = args.includes("--replace");
  let expiresAtMs = null;
  let startsAtIso = "";
  const values = [];
  for (const arg of args) {
    if (arg === "--replace") continue;
    if (arg.startsWith("--expires-at=")) {
      expiresAtMs = parseTimestamp("--expires-at", arg.slice("--expires-at=".length));
      continue;
    }
    if (arg.startsWith("--starts-at=")) {
      const ms = parseTimestamp("--starts-at", arg.slice("--starts-at=".length));
      startsAtIso = new Date(ms).toISOString();
      continue;
    }
    const value = Number(arg);
    if (Number.isFinite(value) && value > 0 && value <= 100) values.push(value);
  }
  return {
    replace,
    percents: values.length > 0 ? values : DEFAULT_PERCENTS,
    expiresAtSeconds: expiresAtMs == null ? null : Math.floor(expiresAtMs / 1000),
    expiresAtIso: expiresAtMs == null ? "" : new Date(expiresAtMs).toISOString(),
    startsAtIso
  };
}

async function main() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is missing. Use --env-file=.env.local");
  }

  const { replace, percents, expiresAtSeconds, expiresAtIso, startsAtIso } = parseArgs(process.argv);
  const stripe = new Stripe(key);
  const outPath = resolve(process.cwd(), "stripe-promo-codes.local.json");

  let existing = {
    createdAt: new Date().toISOString(),
    mode: key.startsWith("sk_live_") ? "live" : "test",
    codes: []
  };
  if (existsSync(outPath)) {
    try {
      existing = JSON.parse(readFileSync(outPath, "utf8"));
      if (!Array.isArray(existing.codes)) existing.codes = [];
    } catch {
      // rewrite if corrupt
    }
  }

  const deactivated = [];
  if (replace && existing.codes.length > 0) {
    for (const entry of existing.codes) {
      if (!entry.promotionCodeId) continue;
      try {
        await stripe.promotionCodes.update(entry.promotionCodeId, { active: false });
        deactivated.push({ ...entry, active: false });
        console.log(`Deactivated ${entry.code}`);
      } catch (error) {
        console.warn(`Could not deactivate ${entry.code}:`, error instanceof Error ? error.message : error);
      }
    }
  }

  const created = [];
  for (const percent of percents) {
    const code = makeAviatorCode(percent);
    const purpose = percent === 100 ? "test_discount" : "private_discount";
    const coupon = await stripe.coupons.create({
      percent_off: percent,
      duration: "forever",
      name:
        percent === 100
          ? "Private test 100% off"
          : startsAtIso || expiresAtIso
            ? `${percent}% off (dated)`
            : `Private ${percent}% off`,
      ...(expiresAtSeconds ? { redeem_by: expiresAtSeconds } : {}),
      metadata: {
        purpose,
        percent_off: String(percent),
        ...(startsAtIso ? { starts_at: startsAtIso } : {}),
        ...(expiresAtIso ? { expires_at: expiresAtIso } : {})
      }
    });

    const promotionCode = await stripe.promotionCodes.create({
      promotion: { type: "coupon", coupon: coupon.id },
      code,
      active: true,
      ...(expiresAtSeconds ? { expires_at: expiresAtSeconds } : {}),
      metadata: {
        percent_off: String(percent),
        purpose,
        ...(startsAtIso ? { starts_at: startsAtIso } : {}),
        ...(expiresAtIso ? { expires_at: expiresAtIso } : {})
      }
    });

    created.push({
      percentOff: percent,
      code: promotionCode.code,
      couponId: coupon.id,
      promotionCodeId: promotionCode.id,
      active: true,
      startsAt: startsAtIso || null,
      expiresAt: expiresAtIso || null
    });

    console.log(`${percent}% → ${promotionCode.code}`);
  }

  const payload = {
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    mode: key.startsWith("sk_live_") ? "live" : "test",
    codes: replace ? created : [...existing.codes, ...created],
    deactivated: replace ? [...(existing.deactivated || []), ...deactivated] : existing.deactivated || []
  };

  writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
  console.log(`\nSaved to ${outPath} (do not commit).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
