import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { followLink } from "../adapters/kit/signupSteps";

/**
 * Best Buy's create-account form (/identity/newAccount) works only with the token its sign-in
 * page hands out, so the run opens "Sign in or create your account" and follows its "Create an
 * account" link. The form asks for first and last name, email, password twice and a mobile
 * number, with optional "Use for Account Recovery" and "Keep me signed in" boxes (left as they
 * are), and ends in "Create an Account", which agrees to the terms by the click itself. "Create
 * a business account" is a different link and never followed.
 */
export default {
  kind: "signup",
  id: "best-buy-signup",
  name: "Best Buy",
  startUrl: "https://www.bestbuy.com/identity/global/signin",
  allowedDomains: ["bestbuy.com"],
  async fill(ctx) {
    await followLink(ctx.cdp, /^create an account$/i);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
