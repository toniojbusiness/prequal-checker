import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CoolStuffInc.com, on its own storefront. Its log-in page opens on its sign-in tab; the
 * "Create Account" tab (div.lore_tab[data-tab="create-account"]) shows the create-account form: email, the password twice and a newsletter box (unticked if the site
 * ticks it). "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "coolstuffinc-signup",
  name: "CoolStuffInc.com",
  startUrl: "https://www.coolstuffinc.com/user_login.php",
  allowedDomains: ["coolstuffinc.com"],
  async fill(ctx) {
    const form = "form#caForm";
    await ctx.cdp.click('.lore_tab[data-tab="create-account"]', 30_000);
    await ctx.cdp.waitFor(form, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
