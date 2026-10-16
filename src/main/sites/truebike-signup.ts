import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TrueKinetix TrueBike (a bike-fit and athlete platform, free athlete account), on its own Django
 * site: "Create an account" asks the email twice, a username (the profile's) and the password
 * twice; "Sign up" creates it and emails a link to confirm the address.
 */
export default {
  kind: "signup",
  id: "truebike-signup",
  name: "TrueKinetix TrueBike",
  startUrl: "https://athletes.truekinetix.com/accounts/signup/",
  allowedDomains: ["truekinetix.com"],
  category: "fitness",
  emailed: { from: ["truekinetix.com"], link: "truekinetix.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password2"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
