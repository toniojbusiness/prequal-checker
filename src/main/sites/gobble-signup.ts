import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Gobble (15-minute meal kits, delivered in the US), on its own Rails site: /signup asks the
 * email, a password and the ZIP code; "Get Cooking!" creates the account before any plan is
 * chosen. The run ends there: no plan, menu or card is ever picked.
 */
export default {
  kind: "signup",
  id: "gobble-signup",
  name: "Gobble",
  startUrl: "https://app.gobble.com/signup/registrations/new",
  allowedDomains: ["gobble.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#new_registration";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^get cooking!?$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
