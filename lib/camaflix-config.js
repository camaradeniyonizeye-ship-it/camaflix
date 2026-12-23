/* lib/camaflix-config.js — the single source of truth for Camaflix service
   facts shared by the site AI (lib/api/chat.js), the WhatsApp responder
   bridge (scripts/whatsapp-bot.mjs) and the Cloudflare Worker
   (workers/camaflix-whatsapp). Edit prices/numbers HERE only.

   Plain CommonJS so every consumer can load it without build tooling:
   - Node CJS:            require("../camaflix-config")
   - Node ESM (.mjs):     import CFG from "../camaflix-config.js"  (default export)
   - Cloudflare Workers:  import CFG from "../lib/camaflix-config.js" (wrangler bundles it)
*/

/* Single source of truth for the public site origin. NEXT_PUBLIC_SITE_URL is
   set on the Cloudflare deployment (custom domain or workers.dev); the
   fallback is the Worker's default workers.dev URL. Guarded so this file also
   loads in plain Workers without the nodejs_compat process shim. */
const SITE = (String((typeof process !== "undefined" && process.env && process.env.NEXT_PUBLIC_SITE_URL) || "").trim().replace(/\/+$/, "")) || "https://camaflixfilms.camaradeniyonizeye.workers.dev";

const SUPPORT_PHONE = "+250 798 373 539";
const SUPPORT_PHONE_DIGITS = "250798373539";

const MOMO_NAME = "Camarade";
const MOMO_CODE = "1599372";
const AIRTEL_NAME = "Camarade";
const AIRTEL_CODE = "881599372";

/* VIP pass tiers — days/label/price. amountRwf is the exact expected payment. */
const VIP_PLANS = [
  { days: 1, label: "Daily Pass", amountRwf: 500 },
  { days: 7, label: "Weekly Pass", amountRwf: 1500 },
  { days: 30, label: "Monthly VIP", amountRwf: 3000 },
  { days: 90, label: "Quarterly Pro", amountRwf: 8000 },
  { days: 365, label: "Annual Ultra", amountRwf: 12000 },
];

/* Ready-made sentence for AI system prompts so every agent states pricing
   identically. */
const VIP_LINE =
  "VIP passes: " +
  VIP_PLANS.map((p) => p.label + " " + p.amountRwf + " RWF").join(", ") +
  " - paid via MTN MoMo to " + MOMO_NAME + " code " + MOMO_CODE +
  " or Airtel Money to " + AIRTEL_NAME + " " + AIRTEL_CODE +
  ", then confirmed on WhatsApp " + SUPPORT_PHONE + ".";

/* Canonical interpreter (umusobanuzi) roster used by matching + prompts. */
const INTERPRETERS = [
  "Rocky Kimomo", "Junior Giti", "Sankara", "Savimbi", "Gaheza", "Perfect",
  "Caleb", "B the Great", "Dylan", "Fazzo", "Pk", "Senior", "Yanga",
  "Nkuba", "Hakim", "Bruce", "Kappo", "Siniya", "Mungeli", "Kim",
  "Lee Creator", "VJ TCR",
];

module.exports = {
  SITE,
  SUPPORT_PHONE,
  SUPPORT_PHONE_DIGITS,
  MOMO_NAME,
  MOMO_CODE,
  AIRTEL_NAME,
  AIRTEL_CODE,
  VIP_PLANS,
  VIP_LINE,
  INTERPRETERS,
};
