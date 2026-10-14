import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TFE Hotels' free eClub (A by Adina, Adina, Vibe, Quincy, Travelodge Hotels Australia and New
 * Zealand, Rendezvous), on its own site: /en/eclub-sign-up/ asks first and last name, the country
 * (from the field's list), the email and a password, with the language choice left as it is, a
 * newsletter box (left unticked) and the privacy-policy box, ticked; "SIGN UP" creates the
 * membership. (Travelodge Hotels here is the Australian chain, not Travelodge UK.)
 */
export default {
  kind: "signup",
  id: "tfehotels-signup",
  name: "TFE Hotels eClub",
  startUrl: "https://www.tfehotels.com/en/eclub-sign-up/",
  allowedDomains: ["tfehotels.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#sign_up_form";
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
