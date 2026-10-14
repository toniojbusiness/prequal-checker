import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ARKON OFF-ROAD (off-road truck wheels and accessories, Wisconsin), on its own site: the log-in
 * page shows its sign-in form (never filled), and "Don't have an account?" swaps in the "Get
 * Access" form, which asks the email and the password
 * twice (8 or more characters); "Create Account" creates the account ("By continuing, you agree to
 * ARKON OFF-ROAD Terms of Service, Privacy Policy").
 */
export default {
  kind: "signup",
  id: "arkonoffroad-signup",
  name: "ARKON OFF-ROAD",
  startUrl: "https://www.arkonoffroad.com/auth/login?t=user&request_url=%2Fmy-account",
  allowedDomains: ["arkonoffroad.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#signup-form";
    await ctx.cdp.waitFor("form#login-form #login-pass", 30_000);
    if (!(await ctx.cdp.exists(`${form} #confirm-signup-pass`))) await clickLink(ctx.cdp, /^don.t have an account\??$/i);
    await ctx.cdp.waitFor(`${form} #confirm-signup-pass`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
