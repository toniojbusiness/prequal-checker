import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * igourmet (cheese and specialty foods), on its own ASP.NET store. Its account page is one page-wide
 * form holding the sign-in, password-recovery and create parts; only the create part (first and
 * last name, email and the password twice) is filled, and its "Create account" makes the account.
 * The menu's email-offer box is never filled.
 */
export default {
  kind: "signup",
  id: "igourmet-signup",
  name: "igourmet",
  startUrl: "https://igourmet.com/account/login",
  allowedDomains: ["igourmet.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "div#create_customer";
    await ctx.cdp.waitFor(`${form} input[id$="registerConfirmPassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
