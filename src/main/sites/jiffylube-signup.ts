import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Jiffy Lube's own site: first and last name, email, password twice and a required terms box; "Sign
 * Up" makes it. A Cookiebot dialog covers the form first.
 */
export default {
  kind: "signup",
  id: "jiffylube-signup",
  name: "Jiffy Lube",
  startUrl: "https://www.jiffylube.com/account/create",
  allowedDomains: ["jiffylube.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#confirmPassword', 30_000);
    // Its Cookiebot dialog covers the terms box until answered: "Deny" keeps the optional cookies off.
    await clickIfShown(ctx.cdp, "#CybotCookiebotDialogBodyButtonDecline", 8000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input#confirmPassword)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
