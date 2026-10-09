import { clickPastCovers, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Sally Beauty's login page has a "New Customers" tab with the whole create-account form (name,
 * email, phone, password, an optional birthday month and day), ending in "Create Account". The
 * form's "Join Sally Beauty Rewards" box and its email and text offers are left as they are. A
 * newsletter pop-up opens over the page a moment after it loads, and a cookie banner covers the
 * bottom; both are closed first, the banner with "Reject Optional Cookies".
 */
export default {
  kind: "signup",
  id: "sally-beauty-signup",
  name: "Sally Beauty",
  startUrl: "https://www.sallybeauty.com/login",
  allowedDomains: ["sallybeauty.com"],
  async fill(ctx) {
    await clickIfShown(ctx.cdp, "#onetrust-reject-all-handler", 8000);
    await clickIfShown(ctx.cdp, "[data-evg-dismissal]", 8000);
    // The pop-up and banner can show up late and cover the tab: close whichever did, then retry.
    for (let attempt = 1; ; attempt++) {
      try {
        await clickPastCovers(ctx.cdp, 'a[href="#register"]');
        break;
      } catch (err) {
        if (attempt === 4 || !(err instanceof Error && /off screen or covered/.test(err.message))) throw err;
        await clickIfShown(ctx.cdp, "#onetrust-reject-all-handler", 1000);
        await clickIfShown(ctx.cdp, "[data-evg-dismissal]", 3000);
      }
    }
    await clickIfShown(ctx.cdp, "[data-evg-dismissal]", 2000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
