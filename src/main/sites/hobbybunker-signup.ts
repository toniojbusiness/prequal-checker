import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hobby Bunker (scale model kits), on its own site: first and last name, an optional phone, the
 * email (its username), the password twice and a newsletter box the site ticks, unticked; "Create
 * Account" makes the account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "hobbybunker-signup",
  name: "Hobby Bunker",
  startUrl: "https://hobbybunker.com/members/register",
  allowedDomains: ["hobbybunker.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#contacts-contact-form";
    await ctx.cdp.waitFor(`${form} input#Members_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
