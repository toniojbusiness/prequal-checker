import { clickIfShown, closeKlaviyoPopup } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * DMC (embroidery floss and needlework), on its US Spree store: email, the password twice and a
 * mailing-list box, unticked if the site ticks it; "Create" makes the account. Its Cookiebot
 * banner, which covers the button, is answered "Deny", and its newsletter offer pop-up is closed
 * first.
 */
export default {
  kind: "signup",
  id: "dmc-signup",
  name: "DMC",
  startUrl: "https://www.dmc.com/US/en/account/sign_up",
  allowedDomains: ["dmc.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#new_spree_user";
    await ctx.cdp.waitFor(`${form} input#spree_user_password_confirmation`, 30_000);
    await clickIfShown(ctx.cdp, "#CybotCookiebotDialogBodyButtonDecline", 3000);
    await closeKlaviyoPopup(ctx, 3000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
