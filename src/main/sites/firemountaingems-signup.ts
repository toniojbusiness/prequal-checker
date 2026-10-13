import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Fire Mountain Gems and Beads (beads and jewelry supplies), on Salesforce Commerce Cloud: first and
 * last name, phone (it sends no code), email, the password twice, and an email-specials box,
 * unticked if the site ticks it; "Create An Account" makes the account. Attentive's offer pop-up,
 * which takes the keyboard focus, is closed first. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "firemountaingems-signup",
  name: "Fire Mountain Gems and Beads",
  startUrl: "https://www.firemountaingems.com/create-account/?action=register",
  allowedDomains: ["firemountaingems.com"],
  platform: "sfcc",
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input#registration-form-password-confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2, beforePage: async () => void (await closeOfferPopup(ctx, 3000)) });
  },
} satisfies SignupAdapter;
