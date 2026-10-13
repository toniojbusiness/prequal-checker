import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form#user-register-form, form.user-register-form";

/**
 * Tennessee State Parks' free account (its official site, on Drupal): "Create new account" asks the
 * email and first and last name, and emails a one-time link to set the password, which Gmail opens
 * in the panel, and its page takes the saved one.
 */
export default {
  kind: "signup",
  id: "tnstateparks-signup",
  name: "Tennessee State Parks",
  startUrl: "https://tnstateparks.com/user/register",
  allowedDomains: ["tnstateparks.com"],
  category: "travel",
  emailed: { from: ["tnstateparks.com"], link: "tnstateparks.com", setPassword: /^(save|set|submit)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
