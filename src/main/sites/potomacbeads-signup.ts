import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Potomac Beads (bead and jewelry-making supplies, Hagerstown, Maryland), on UltraCart: the My
 * Account page holds a sign-in form and, beside it, the register form (the email and the password
 * twice), whose button is drawn by the page's script; it creates the account. The sign-in form is
 * never filled.
 */
export default {
  kind: "signup",
  id: "potomacbeads-signup",
  name: "Potomac Beads",
  startUrl: "https://www.potomacbeads.com/cgi-bin/UCMyAccount?merchantId=PMAX&OVERRIDECONTINUESHOPPINGURL=https://www.potomacbeads.com",
  allowedDomains: ["potomacbeads.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[name="passwordConfirm"])';
    await clickButton(ctx.cdp, /^sign up\.$/i, 30_000);
    await ctx.cdp.waitFor(`${form} input[name="passwordConfirm"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(register|create( (an |my )?account)?|sign up)$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
