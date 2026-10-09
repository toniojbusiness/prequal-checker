import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Backcountry's sign-in page shows "Create A New Account" beside its sign-in and reset-password
 * forms: name (one box for the full name), the email, a "Deals, secrets, and reviews" email box,
 * left as it is, and the password twice (at least 8 characters, with a special character).
 * "Create New Account" creates the account; no box agrees to terms. The footer's newsletter is
 * a form of its own, so only the account form is filled.
 */
export default {
  kind: "signup",
  id: "backcountry-signup",
  name: "Backcountry",
  startUrl: "https://www.backcountry.com/Store/account/login.jsp",
  allowedDomains: ["backcountry.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="/atg/userprofiling/ProfileFormHandler.value.displayName"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
