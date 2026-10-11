import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Create Account" is a link without an address, so it is marked as the button it is. */
const MARK_SUBMIT = `document.querySelector("form#registrationform a#createAccount")?.setAttribute("role", "button")`;

/**
 * Destination Lighting, on its own storefront. Its log-in page holds the sign-in form and, below
 * it, the registration form: first and last name, ZIP, email, the password twice and a "members
 * only club" email-list box the site ticks (unticked). "Create Account" (see MARK_SUBMIT) creates
 * the account.
 */
export default {
  kind: "signup",
  id: "destinationlighting-signup",
  name: "Destination Lighting",
  startUrl: "https://www.destinationlighting.com/login.jhtml",
  allowedDomains: ["destinationlighting.com"],
  async fill(ctx) {
    const form = "form#registrationform";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(MARK_SUBMIT);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
