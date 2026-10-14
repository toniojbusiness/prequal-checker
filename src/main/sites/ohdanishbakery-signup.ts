import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** O&H Danish Bakery (kringle, Racine), on its own site: its create page asks a user ID (the profile's username), the password twice, name, address, phone and email, with its birthday-club, promotions, texts and catalog boxes left unticked; "Sign Up" creates the account. */
export default {
  kind: "signup",
  id: "ohdanishbakery-signup",
  name: "O&H Danish Bakery",
  startUrl: "https://www.ohdanishbakery.com/create-account",
  allowedDomains: ["ohdanishbakery.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
