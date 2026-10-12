import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Discraft's own site: name, country, state, address, phone, email and password twice; "Submit"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "discraft-signup",
  name: "Discraft",
  startUrl: "https://www.discraft.com/profile/register?returnurl=https%3a%2f%2fwww.discraft.com%2f",
  allowedDomains: ["discraft.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#LoginData_ConfirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: 'form:has(input#LoginData_ConfirmPassword)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
