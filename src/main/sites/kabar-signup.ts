import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * KA-BAR (knives), on its official US store: first and last name, the email twice, the password
 * twice and "Join our KA-BAR mailing list", unticked if the site ticks it; "Create Account" makes the
 * account. The footer's newsletter form is never filled.
 */
export default {
  kind: "signup",
  id: "kabar-signup",
  name: "KA-BAR",
  startUrl: "https://www.kabar.com/account/create",
  allowedDomains: ["kabar.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form[name="createMyAccountForm"]';
    await ctx.cdp.waitFor(`${form} input#passwordConfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
