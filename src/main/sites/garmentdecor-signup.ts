import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule, from its hint: "At least 8 characters". */
const PASSWORD_RULE = /^.{8,}$/;

/**
 * Garment Decor (custom screen printing and embroidery on apparel, Montclair, California), on its
 * own site: /signup asks a full name, the email and the password twice; its "Create Account"
 * creates the account. "Continue with Google" is never clicked.
 */
export default {
  kind: "signup",
  id: "garmentdecor-signup",
  name: "Garment Decor",
  startUrl: "https://www.garmentdecor.com/signup",
  allowedDomains: ["garmentdecor.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form:has(#confirm-password)";
    await ctx.cdp.waitFor(`${form} #confirm-password`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Garment Decor takes only passwords of 8 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
