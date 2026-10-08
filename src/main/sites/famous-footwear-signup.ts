import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A free Famous Footwear account is a Famously You Rewards membership. Cloudflare first asks
 * the visitor to confirm they are human, which goes to the user. The sign-in page then asks
 * for the email ("Enter Your Email to Sign In or Sign Up"); its Continue only looks the email
 * up. A known one gets "Welcome Back!" and a password box; a new one gets "Become a Member"
 * (name, password, birthday, phone, optional text and email sign-ups and shopping
 * preferences), ending in "Create Account", whose click agrees to the terms.
 */
export default {
  kind: "signup",
  id: "famous-footwear-signup",
  name: "Famous Footwear",
  startUrl: "https://www.famousfootwear.com/account/sign-in",
  allowedDomains: ["famousfootwear.com"],
  async fill(ctx) {
    // The page draws its email box a while after loading, looking settled and empty until then.
    await ctx.cdp.waitFor("#accountlookupdefault-component-email-address", 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
