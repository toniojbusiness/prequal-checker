import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form#user-register-form";

/**
 * American Ancestors (the New England Historic Genealogical Society's free guest account), on
 * Drupal. "Create new account" asks the email and a username (the profile's), with an optional
 * picture (left empty) and a contact-form box (left as it is), and emails a one-time link to set
 * the password, which Gmail opens in the panel. Paid membership is separate.
 */
export default {
  kind: "signup",
  id: "americanancestors-signup",
  name: "American Ancestors",
  startUrl: "https://www.americanancestors.org/user/register",
  allowedDomains: ["americanancestors.org"],
  category: "education",
  emailed: { from: ["americanancestors.org"], link: "americanancestors.org", setPassword: /^(save|set|submit)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input#edit-name`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
