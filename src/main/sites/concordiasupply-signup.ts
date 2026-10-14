import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Concordia Supply (church, school and Vacation Bible School supplies), on BigCommerce with its own
 * sign-in box: its create-account page shows an email step, and "Create an account" opens the
 * create form instead (the email, a password, first and last name and a phone, no code texted;
 * "Church / Organization" left empty). "Create account & get 200 points" creates the account.
 */
export default {
  kind: "signup",
  id: "concordiasupply-signup",
  name: "Concordia Supply",
  startUrl: "https://www.concordiasupply.com/login.php?action=create_account",
  allowedDomains: ["concordiasupply.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = "form#unifiedAuth-register";
    const shown = `document.querySelector("${form} #reg_password")?.getClientRects().length > 0`;
    // The form is in the page from the start, hidden.
    await ctx.cdp.waitUntil(`!!document.querySelector("${form} #reg_password")`, 30_000, "the create-account form");
    if (!(await ctx.cdp.evaluate<boolean>(shown))) await clickButtonIfShown(ctx.cdp, /^create an account$/i, 10_000);
    await ctx.cdp.waitUntil(shown, 15_000, "the create-account form");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account\b/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
