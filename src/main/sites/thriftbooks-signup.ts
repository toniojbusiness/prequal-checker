import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ThriftBooks, on its own storefront. Its new-account page (/account/create-account/, its own page
 * since October 2026): first and last name, email, a password, an optional birthday, an offers
 * box the site ticks (unticked), and a texts box (left). "Create Account" creates the account. Its
 * Library Advantage accounts, for libraries, are a separate sign-up and not this one.
 */
export default {
  kind: "signup",
  id: "thriftbooks-signup",
  name: "ThriftBooks",
  startUrl: "https://www.thriftbooks.com/account/create-account/",
  allowedDomains: ["thriftbooks.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
