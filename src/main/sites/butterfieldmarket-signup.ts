import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="fp-input-password"])';

/**
 * Butterfield Market (Chicago suburbs), on Freshop's storefront: its My Account page's create link
 * opens "Create Account" (name, email twice, password twice, a phone); "CREATE ACCOUNT" creates
 * the account. Its email-list box is left unticked.
 */
export default {
  kind: "signup",
  id: "butterfieldmarket-signup",
  name: "Butterfield Market",
  startUrl: "https://www.butterfieldmarket.com/my-account",
  allowedDomains: ["butterfieldmarket.com"],
  category: "retail-food",
  async fill(ctx) {
    await clickLink(ctx.cdp, /create (an )?account/i);
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
