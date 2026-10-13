import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Abt Electronics (appliances and electronics), on its own site: its account page's "Create an
 * Account" opens the register form in place (name, email, password twice and a special-offers box,
 * left unticked); "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "abt-signup",
  name: "Abt Electronics",
  startUrl: "https://www.abt.com/resources/pages/account.php",
  allowedDomains: ["abt.com"],
  category: "retail-electronics",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create an account$/i);
    const form = 'form:has(input[name="password2"])';
    await ctx.cdp.waitFor(form, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
