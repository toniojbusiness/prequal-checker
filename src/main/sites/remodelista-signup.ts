import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Remodelista (Interluxe Group's home design publication; a free account for saved favorites), on WordPress: its account page's
 * "Create Account" form asks the email and the password twice; that form's "Create Account"
 * creates it. The page's other "Create Account" button, outside the form, is never clicked.
 */
export default {
  kind: "signup",
  id: "remodelista-signup",
  name: "Remodelista",
  startUrl: "https://www.remodelista.com/my-account/",
  allowedDomains: ["remodelista.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form:has(input[name="confirm-password"])';
    await ctx.cdp.waitFor(`${form} input[name="confirm-password"]`, 30_000);
    // One form, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
