import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password rule: 8 or more characters with an uppercase letter, a number or a symbol. */
const PASSWORD_RULE = /^(?=.*([A-Z]|\d|[^A-Za-z0-9])).{8,}$/;

/**
 * Halo Collar (GPS dog collars), on its own sign-in site (auth.halocollar.com): "Sign up for Your
 * Account" takes the email and one password; "Sign Up" makes the free account and accepts the Terms
 * of Service by the click (no collar or plan is needed). Apple, Google and Facebook are never clicked.
 */
export default {
  kind: "signup",
  id: "halocollar-signup",
  name: "Halo Collar",
  startUrl: "https://auth.halocollar.com/pages/account/sign-up",
  allowedDomains: ["halocollar.com"],
  category: "pets",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Halo takes only passwords of 8 or more characters with an uppercase letter, a number or a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
