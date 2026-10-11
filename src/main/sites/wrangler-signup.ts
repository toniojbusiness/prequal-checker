import { handOffIfBlocked } from "../adapters/guards";
import { closeOfferPopup } from "../adapters/kit/overlays";
import { clickIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A free Wrangler account is a Wrangler Rewards membership. Its login page's "Sign Up" opens
 * "Welcome to Wrangler Rewards" over the page: first and last name, the email and a password
 * (at least 8 characters, with a digit, a special character, an upper- and a lower-case
 * letter), ending in "JOIN NOW". That click agrees to the Rewards terms and to Wrangler's
 * marketing emails, with no way to opt out of the emails. The run unticks only optional
 * marketing boxes, so this is unchanged. Cloudflare's "Performing security verification" page
 * came before the first page of every fresh visit while mapping (10 of 10), and never moved on
 * by itself (45 s); the global checks load it again once, which has got the page every time.
 * OneTrust's cookie notice offers only its close button, and Attentive's text-offers pop-up
 * can open a few seconds in.
 */
export default {
  kind: "signup",
  id: "wrangler-signup",
  name: "Wrangler",
  startUrl: "https://www.wrangler.com/account/login",
  allowedDomains: ["wrangler.com"],
  platform: "sfcc",
  async fill(ctx) {
    const { cdp } = ctx;
    const tab = "#register-tab";
    try {
      await cdp.waitFor(tab, 15_000);
    } catch {
      await handOffIfBlocked(ctx);
      await cdp.waitFor(tab, 15_000);
    }
    // The notice is drawn as a dialog, which hides the page behind it from the filler.
    await clickIfShown(cdp, "#onetrust-banner-sdk .onetrust-close-btn-handler", 5000);
    await closeOfferPopup(ctx);
    await cdp.click(tab);
    const form = 'form:has(input[name="dwfrm_profile_customer_firstname"])';
    await cdp.waitFor(`${form} input[name="dwfrm_profile_login_password"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
