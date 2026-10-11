import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * WORX, on its own HCL Commerce storefront. Its register page is one form: first and last name,
 * the password twice, the logon email, an email-updates box (unticked if the site ticks it) and
 * "Remember me" (left). "Complete registration" creates the account; the site then emails a link
 * activating it, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "worx-signup",
  name: "WORX",
  startUrl: "https://www.worx.com/en-us/worxus/register",
  allowedDomains: ["worx.com"],
  emailed: { from: ["worx.com"], link: "worx.com" },
  async fill(ctx) {
    const form = 'form:has(input[name="logonPasswordVerify"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^complete registration$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
