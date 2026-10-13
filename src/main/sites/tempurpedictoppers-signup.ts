import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Tempur-Pedic Toppers (Tempur-Pedic's official topper and pillow store): its register page takes the
 * email and one password; "Create Account" makes the account. The footer's offers box is never filled.
 */
export default {
  kind: "signup",
  id: "tempurpedictoppers-signup",
  name: "Tempur-Pedic Toppers",
  startUrl: "https://www.tempurpedictoppers.com/store/accounts/register/",
  allowedDomains: ["tempurpedictoppers.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[action="/store/accounts/register/"]';
    await ctx.cdp.waitFor(`${form} input#id_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
