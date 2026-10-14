import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bluestone Wales (the holiday park and lodges in Pembrokeshire, Wales), on its own Next.js site:
 * /sign-up asks the email and a password; "Create an account" creates the account (breaks are
 * booked separately). A confirmation link may be emailed, opened from Gmail.
 */
export default {
  kind: "signup",
  id: "bluestonewales-signup",
  name: "Bluestone Wales",
  startUrl: "https://www.bluestonewales.com/sign-up",
  allowedDomains: ["bluestonewales.com"],
  category: "travel",
  emailed: { from: ["bluestonewales.com"], link: "bluestonewales.com" },
  async fill(ctx) {
    const form = "form:has(#registerFormPassword)";
    await ctx.cdp.waitFor(`${form} #registerFormPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
