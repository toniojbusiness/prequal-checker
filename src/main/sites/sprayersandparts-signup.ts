import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule, from its label: "Password (8+ characters)". */
const PASSWORD_RULE = /^.{8,}$/;

/**
 * SprayersAndParts (Graco airless paint sprayers, parts and accessories, Houston), on its own site:
 * /register/ asks first and last name, the email, a phone (no code is texted) and a password, with a
 * deals box left unticked; its "Create Account" (a script button) creates the account and agrees to
 * the terms by the click itself. The header's search buttons are never clicked.
 */
export default {
  kind: "signup",
  id: "sprayersandparts-signup",
  name: "SprayersAndParts",
  startUrl: "https://www.sprayersandparts.com/register/",
  allowedDomains: ["sprayersandparts.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#register_form";
    await ctx.cdp.waitFor(`${form} #password_field`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "SprayersAndParts takes only passwords of 8 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
