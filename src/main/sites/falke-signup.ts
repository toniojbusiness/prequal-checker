import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** FALKE (socks and hosiery), on its own US store: its register page asks a title, the name, email, a birthday and the password, with a newsletter box left unticked; "Create an Account", outside the form, creates the account. Its email pop-up is closed first. */
export default {
  kind: "signup",
  id: "falke-signup",
  name: "FALKE",
  startUrl: "https://www.falke.com/us_en/register/account/",
  allowedDomains: ["falke.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
