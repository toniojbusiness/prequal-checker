import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ThriftBooks, on its own storefront. Its log-in page shows the sign-in form; its "Create an
 * Account" link shows the new-account form in its place: first and last name, email twice, a password, an optional birthday (month
 * and day), an offers box the site ticks (unticked), and a texts box that shows a mobile number
 * box (left). "Create Account" creates the account. Its Library Advantage accounts, for
 * libraries, are a separate sign-up and not this one.
 */
export default {
  kind: "signup",
  id: "thriftbooks-signup",
  name: "ThriftBooks",
  startUrl: "https://www.thriftbooks.com/account/login/",
  allowedDomains: ["thriftbooks.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#ExistingAccount_EmailAddress", 30_000);
    await clickLink(ctx.cdp, /^create an account$/i);
    await ctx.cdp.waitFor("#NewAccount_FirstName", 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form:has(#NewAccount_FirstName)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
