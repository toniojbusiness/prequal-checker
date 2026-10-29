import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * J.W. Pepper (sheet music), on its own Azure AD B2C sign-in (login.jwpepper.com): the sign-in
 * page's "Sign up now" opens "User details" (email, password twice, name); "Create" creates the
 * account. An email that has an account gets "User already exists.".
 */
export default {
  kind: "signup",
  id: "jwpepper-signup",
  name: "J.W. Pepper",
  startUrl: "https://www.jwpepper.com/api/io/login",
  allowedDomains: ["jwpepper.com", "vtex.com", "vtexassets.com", "vtex.com.br"],
  category: "retail-hobbies",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^sign up now$/i);
    await ctx.cdp.waitFor("#reenterPassword", 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, existingAccount: /\buser already exists\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
