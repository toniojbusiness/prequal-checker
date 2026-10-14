import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Black Nerd Problems (a pop-culture magazine), on WordPress with MemberPress: its Free level
 * ("Price: Free", no card field) asks first and last name, a street address, city, country, state
 * and ZIP, a username, the email and the password twice; "Sign Up" creates the account. Address
 * line 2, the coupon box and MemberPress' hidden "No val" box are left empty. The page's paid
 * plans and gift forms are never used.
 */
export default {
  kind: "signup",
  id: "blacknerdproblems-signup",
  name: "Black Nerd Problems",
  startUrl: "https://blacknerdproblems.com/register/free/",
  allowedDomains: ["blacknerdproblems.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#mepr_signup_form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
