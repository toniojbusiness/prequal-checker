import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * John Helmer Haberdasher (hats and menswear, Portland, Oregon, since 1921), on Zen Cart: its
 * create-account page asks the name, the address, a phone (no code is texted), the email and the
 * password twice, with an optional company and fax and a newsletter box (unticked if the site
 * ticks it); "Sign Up" makes the account. Zen Cart's hidden spam-trap box is never seen, so never
 * filled.
 */
export default {
  kind: "signup",
  id: "john-helmer-signup",
  name: "John Helmer Haberdasher",
  startUrl: "https://www.johnhelmer.com/index.php?main_page=create_account",
  allowedDomains: ["johnhelmer.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form#createAccountForm";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
