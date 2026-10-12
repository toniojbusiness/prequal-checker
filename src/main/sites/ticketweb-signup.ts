import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="confirmpwd"])';

/**
 * TicketWeb, its own site: its sign-in page's "Create Account" swaps the sign-in form for the
 * create form (name, email, password twice), whose own "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "ticketweb-signup",
  name: "TicketWeb",
  startUrl: "https://www.ticketweb.com/login",
  allowedDomains: ["ticketweb.com"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="loginEmail"]', 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor(FORM, 15_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
