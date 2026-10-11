import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kittle's Furniture's own site (Epiphany): name, address, ZIP, phone, email, password, an offers
 * box, unticked, and a consent box; "Register" makes it. The page's search box shares its form.
 */
export default {
  kind: "signup",
  id: "kittles-signup",
  name: "Kittle's",
  startUrl: "https://www.kittles.com/createaccount.aspx",
  allowedDomains: ["kittles.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#mainForm input#password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form#mainForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
