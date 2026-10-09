import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Orbitz, Travelocity and CheapTickets run on Expedia Group's sign-in service but stay outside
 * its One Key account (expedia-signup.ts): each has its own accounts, terms and rewards
 * ("Orbitz Rewards", "CheapCash"), and signs in with a password on its own /login. Each
 * brand's /signup ("Create an account", linked from its menu's "Create a free account") is one
 * page: email, first and last name and a password, with "Keep me signed in" (left as it is).
 * Its "Continue" creates the account: the page says "By creating an account, I agree to the
 * <brand> Terms and Conditions", with no terms box, and the page's other buttons only go back,
 * show the password or sign in socially. The service's scripts add "I'd like to receive travel
 * deals, special offers, and other information" for some markets; it is optional and left as it
 * is. A known email gets "This email address is already associated with an account". The
 * service can challenge the click with Arkose Labs, which goes to the user.
 */
export function expediaClassicSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/signup`,
    allowedDomains: [domain],
    async fill(ctx) {
      await ctx.cdp.waitFor("#signupFormEmailInput", 30_000);
      return fillSteps(ctx, {
        next: /(?!)/,
        submit: /^continue$/i,
        signUp: true,
        maxSteps: 2,
        existingAccount: /\bthis email address is already associated with an account\b/i,
      });
    },
  };
}
