import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Fossil's sign-in page shows its "CREATE AN ACCOUNT" form at ?action=register: first and last
 * name, an optional phone number, email and its confirmation, password and its confirmation (8 or
 * more characters with an upper-case letter, a number and one of the symbols it lists), then "Sign
 * up to receive Fossil emails", left as it is. The form has no box for texts, so the phone signs
 * up for nothing. "Create Account" creates the account. Cloudflare often checks the visitor first
 * ("Performing security verification", with a "Verify you are human" box), above all on a fresh
 * session's first page; that goes to the user. The footer's email box has its own "JOIN" button,
 * outside the form.
 */
export default {
  kind: "signup",
  id: "fossil-signup",
  name: "Fossil",
  startUrl: "https://www.fossil.com/en-us/login/?action=register",
  allowedDomains: ["fossil.com"],
  platform: "sfcc",
  async fill(ctx) {
    const form = 'form:has(input[name="dwfrm_profile_customer_firstname"])';
    // The check replaces the page, so the form can't show until the user has passed it.
    await handOffIfBlocked(ctx);
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
