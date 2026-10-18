import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Beautiful Rooms Furniture (a furniture store, western Massachusetts), on Zen Cart: its
 * create-account page asks the name, the address, a phone (no code is texted), the email and the
 * password twice, with an optional company and fax and a newsletter box (unticked if the site
 * ticks it); "Submit the Information" makes the account. Zen Cart's hidden spam-trap box is never
 * seen, so never filled.
 */
export default {
  kind: "signup",
  id: "beautiful-rooms-signup",
  name: "Beautiful Rooms Furniture",
  startUrl: "https://www.beautifulrooms.net/index.php?main_page=create_account",
  allowedDomains: ["beautifulrooms.net"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form#createAccountForm";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit the information$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
