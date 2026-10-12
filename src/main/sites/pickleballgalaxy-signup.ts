import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pickleball Galaxy's own Miva store: its create form beside the sign-in forms (first and last
 * name, email and password), with reCAPTCHA v3 (no box); "Create My Account" makes it.
 */
export default {
  kind: "signup",
  id: "pickleballgalaxy-signup",
  name: "Pickleball Galaxy",
  startUrl: "https://www.pickleballgalaxy.com/customer-login.html",
  allowedDomains: ["pickleballgalaxy.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#l-register_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form: 'form:has(input#l-register_password)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
