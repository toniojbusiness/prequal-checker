import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Replacements, Ltd. (china, crystal and silver), on its own Okta sign-in (signin.replacements.com):
 * "Sign up" opens the register form (email, password twice, name); "Create Account" creates the
 * account and opens "register-complete"; Replacements then emails a link to activate it, which the
 * run opens from Gmail.
 */
export default {
  kind: "signup",
  id: "replacements-signup",
  name: "Replacements, Ltd.",
  startUrl: "https://signin.replacements.com/",
  allowedDomains: ["replacements.com"],
  emailed: { from: ["replacements.com"], link: "replacements.com" },
  category: "retail-home",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^sign up$/i);
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
