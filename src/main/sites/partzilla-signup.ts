import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="passwordConfirmation"])';

/**
 * Partzilla (powersports and auto parts), its own site: one register form (name, email twice,
 * password twice, an optional phone); its "SIGN UP" creates the account. Its email offers box is
 * left unticked, and the footer's newsletter form is left alone.
 */
export default {
  kind: "signup",
  id: "partzilla-signup",
  name: "Partzilla",
  startUrl: "https://www.partzilla.com/account/register",
  allowedDomains: ["partzilla.com"],
  category: "retail-tools",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
