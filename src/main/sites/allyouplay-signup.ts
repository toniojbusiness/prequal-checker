import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ALLYOUPLAY (official PC and console game-key store), on its own Nuxt site: /signup asks the email
 * and the password twice, with the required "I accept the Terms of Use, Privacy Policy, Cookie
 * Policy" box, ticked, and "Send me vouchers and news on great promotions", left unticked; "Create
 * Account" creates the account ("Great, the registration was successful. Please check your e-mail
 * for activation instructions"); the activation email is the user's to open.
 */
export default {
  kind: "signup",
  id: "allyouplay-signup",
  name: "ALLYOUPLAY",
  startUrl: "https://allyouplay.com/signup",
  allowedDomains: ["allyouplay.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form:has(#confirmPassword)";
    await ctx.cdp.waitFor(`${form} #confirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
