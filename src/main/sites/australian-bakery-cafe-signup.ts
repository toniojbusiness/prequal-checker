import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Australian Bakery Cafe (Australian meat pies, sausage rolls and desserts, Georgia; ships
 * nationwide), on Zen Cart: its create-account page asks the name, the address, a phone (no code
 * is texted), the email and the password twice, with an optional company and a newsletter box
 * (unticked if the site ticks it); "Submit the Information" makes the account. Zen Cart's hidden
 * spam-trap box is never seen, so never filled.
 */
export default {
  kind: "signup",
  id: "australian-bakery-cafe-signup",
  name: "Australian Bakery Cafe",
  startUrl: "https://australianbakerycafe.com/index.php?main_page=create_account",
  allowedDomains: ["australianbakerycafe.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#createAccountForm";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit the information$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
