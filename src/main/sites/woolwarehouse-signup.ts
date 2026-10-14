import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wool Warehouse (yarn, needles and knitting supplies; a UK store that ships abroad), on Magento
 * without its reCAPTCHA module: /customer/account/create/ asks first and last name, the email and
 * the password twice, with a newsletter box (left unticked) and the "Remember Me" box the site
 * ticks; "Submit" creates the account. Its cookie dialog, which covers the button, is answered "I do
 * not accept".
 */
export default {
  kind: "signup",
  id: "woolwarehouse-signup",
  name: "Wool Warehouse",
  startUrl: "https://www.woolwarehouse.co.uk/customer/account/create/",
  allowedDomains: ["woolwarehouse.co.uk"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#form-validate";
    await ctx.cdp.waitFor(`${form} #confirmation`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^i do not accept$/i, timeoutMs: 8000 });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
