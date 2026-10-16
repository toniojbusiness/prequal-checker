import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Peaches Boutique (prom, pageant and formal dresses, Chicago), on its own site: its log-in page
 * also holds a create form (posting to /my-account/create-account; the order-lookup, sign-in and
 * reset forms beside it are never filled) asking the email and the password twice; "Create
 * Account" creates it.
 */
export default {
  kind: "signup",
  id: "peaches-boutique-signup",
  name: "Peaches Boutique",
  startUrl: "https://www.peachesboutique.com/login",
  allowedDomains: ["peachesboutique.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form[action*="create-account"]';
    await ctx.cdp.waitFor(`${form} input[name="create-password-confirm"]`, 30_000);
    // One form, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
