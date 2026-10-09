import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Puma's account page opens on its "Join Us" tab with ?action=register: first and last name,
 * email and password, and a mailing-list box the site ticks itself, which is unticked.
 * "Create Account" agrees to the terms by the click itself. A cookie notice covers the page
 * first: "Manage Cookies" then "Confirm My Choices" keeps the optional cookies off.
 */
export default {
  kind: "signup",
  id: "puma-signup",
  name: "Puma",
  startUrl: "https://us.puma.com/us/en/account/login?action=register",
  allowedDomains: ["puma.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { settings: /^manage cookies$/i, confirm: /^confirm my choices$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
