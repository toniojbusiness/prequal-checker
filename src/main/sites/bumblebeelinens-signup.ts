import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bumblebee Linens (personalized napkins, handkerchiefs and linens), on its own osCommerce-style
 * PHP store: create_account.php asks first and last name, the email, the street address, city,
 * state, ZIP, country and phone, and the password twice, with an optional fax (left empty), a
 * newsletter box and an offers-by-email-and-text box the site ticks (both unticked); "Continue"
 * creates the account. The footer's newsletter form and the free-hankie pop-up are never filled.
 */
export default {
  kind: "signup",
  id: "bumblebeelinens-signup",
  name: "Bumblebee Linens",
  startUrl: "https://bumblebeelinens.com/create_account.php",
  allowedDomains: ["bumblebeelinens.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[name="create_account"]';
    await ctx.cdp.waitFor(`${form} input[name="confirmation"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
