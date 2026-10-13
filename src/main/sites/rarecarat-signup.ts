import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Rare Carat (diamonds and jewelry), its own site: its register page asks a full name, email and
 * password; "Create account" creates the account ("By signing up on Rare Carat you agree to our
 * Terms"). Its Attentive offer pop-up is closed.
 */
export default {
  kind: "signup",
  id: "rarecarat-signup",
  name: "Rare Carat",
  startUrl: "https://www.rarecarat.com/register",
  allowedDomains: ["rarecarat.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await closeOfferPopup(ctx);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
