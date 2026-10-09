import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Universal Parks & Resorts Vacations, the Universal Studios Hollywood vacation packages site,
 * keeps accounts of its own (its own password and security question), apart from the Universal
 * account at account.universalstudioshollywood.com (universal-hollywood-signup.ts). Its "My
 * Account" page opens on one create-account form: email, phone, password and its confirmation,
 * name, address, postal code (the only required field besides email and password), an optional
 * security question, "*Yes! I would like to receive updates, special offers, and other
 * information from Universal Studios Hollywood", which the site ticks by itself and the run
 * leaves as the site has it, and "*I have read and agree to Universal Studios Terms of Service
 * and Privacy Policy", the one box the page's checks require. Its "Create Account" button posts
 * the form (an ASP.NET postback) and creates the account. The password needs at least 8
 * characters including a number.
 */
export default {
  kind: "signup",
  id: "universal-hollywood-vacations-signup",
  name: "Universal Studios Hollywood Vacations",
  startUrl: "https://res.vacations.universalstudioshollywood.com/Account/Default.aspx?itin=0&tab=AO",
  allowedDomains: ["universalstudioshollywood.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#ctl01_ContentPlaceHolder_account_txtEmail", 30_000);
    // One page, so nothing advances: "Create Account" is the create button.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
