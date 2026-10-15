import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * One Simple Wish (wishes for children in foster care), on its own Yii site: its wish-granter
 * registration asks first and last name, an optional address and phone, the email and a password
 * twice, a corporate code (left empty), a "Remain Anonymous?" choice (left as it is), its required
 * terms box (ticked) and a newsletter box (left unticked); "Submit" creates the free account.
 */
export default {
  kind: "signup",
  id: "onesimplewish-signup",
  name: "One Simple Wish",
  startUrl: "https://www.onesimplewish.org/user/register/wg",
  allowedDomains: ["onesimplewish.org"],
  category: "services",
  async fill(ctx) {
    const form = "form#registerations";
    await ctx.cdp.waitFor(`${form} #user-confirm_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
