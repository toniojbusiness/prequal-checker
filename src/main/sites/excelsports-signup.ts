import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Excel Sports (bike shop), on its own store: email, the password twice, country, name, address
 * and an optional day phone, one form; "Signup" makes the account.
 */
export default {
  kind: "signup",
  id: "excelsports-signup",
  name: "Excel Sports",
  startUrl: "https://www.excelsports.com/account/signup",
  allowedDomains: ["excelsports.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#form-signup";
    await ctx.cdp.waitFor(`${form} input#customer-passwordconfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^signup$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
