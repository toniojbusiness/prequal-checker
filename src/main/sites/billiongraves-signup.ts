import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BillionGraves (gravestone records), on its own site: email, first and last name and the password
 * twice; "Sign Me Up" makes the free account ("Continue with FamilySearch" is never clicked).
 */
export default {
  kind: "signup",
  id: "billiongraves-signup",
  name: "BillionGraves",
  startUrl: "https://billiongraves.com/register",
  allowedDomains: ["billiongraves.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form:has(input[name="ConfirmPassword"])';
    await ctx.cdp.waitFor(`${form} input[name="ConfirmPassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign me up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
