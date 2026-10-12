import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pepe's Pizzeria's own site: its rewards form (first and last name, email, phone, password twice,
 * a date, a terms box and a text-alerts box, unticked); "Join Pepe's Rewards" makes the account.
 */
export default {
  kind: "signup",
  id: "pepespizzeria-signup",
  name: "Pepe's Pizzeria",
  startUrl: "https://pepespizzeria.com/register",
  allowedDomains: ["pepespizzeria.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.pepe-form input#cpwd', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join pepe's rewards$/i, signUp: true, form: 'form.pepe-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
