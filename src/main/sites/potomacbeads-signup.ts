import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Potomac Beads (bead and jewelry-making supplies, Hagerstown, Maryland), on UltraCart: the My
 * Account page shows a sign-in form; its "Sign up." swaps in the register form (the email and the
 * password twice), whose "Sign Up" creates the account. The page draws each form twice (one for
 * wide windows, one for narrow), so the shown register form is marked and filled. The sign-in form
 * and the footer's newsletter box (its "SIGN UP") are never filled.
 */
export default {
  kind: "signup",
  id: "potomacbeads-signup",
  name: "Potomac Beads",
  startUrl: "https://www.potomacbeads.com/cgi-bin/UCMyAccount?merchantId=PMAX&OVERRIDECONTINUESHOPPINGURL=https://www.potomacbeads.com",
  allowedDomains: ["potomacbeads.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form[data-pq-register]";
    await clickButton(ctx.cdp, /^sign up\.$/i, 30_000);
    await ctx.cdp.waitFor('form:has(input[name="passwordConfirm"]) input[name="passwordConfirm"]', 15_000);
    await ctx.cdp.evaluate(`(() => { const f = [...document.querySelectorAll("form")].find((f) => f.querySelector('input[name="passwordConfirm"]')?.getClientRects().length); f?.setAttribute("data-pq-register", ""); return !!f; })()`);
    await ctx.cdp.waitFor(`${form} input[name="passwordConfirm"]`, 5000);
    // One page, so there is never a button to advance with. "Sign Up", not the newsletter's "SIGN UP".
    return fillSteps(ctx, { next: /(?!)/, submit: /^Sign Up$/, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
