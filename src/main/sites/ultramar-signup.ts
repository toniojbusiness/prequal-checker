import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ultramar (ferries from Cancún and Playa del Carmen to Isla Mujeres and Cozumel), on its own
 * Laravel site: the English /en/register asks name(s), last name(s), the email and the password
 * twice; "Register" creates the account (tickets are bought separately).
 */
export default {
  kind: "signup",
  id: "ultramar-signup",
  name: "Ultramar",
  startUrl: "https://www.ultramarferry.com/en/register",
  allowedDomains: ["ultramarferry.com"],
  category: "travel",
  async fill(ctx) {
    const form = 'form[action$="/register"]';
    await ctx.cdp.waitFor(`${form} #password_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
