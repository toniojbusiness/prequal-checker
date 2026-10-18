import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Carolina Custom Design (window blinds, shades and shutters, San Diego), on its own store: its
 * register page holds a log-in form and, beside it, the register form: email and the password
 * twice; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "carolina-custom-design-signup",
  name: "Carolina Custom Design",
  startUrl: "https://www.carolinacustomdesign.net/register/",
  allowedDomains: ["carolinacustomdesign.net"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[action="/register/"]';
    await ctx.cdp.waitFor(`${form} input[name="password2"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
