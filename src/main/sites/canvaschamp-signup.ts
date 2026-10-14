import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CanvasChamp (canvas and photo prints), its free account: /customer/register asks first and last
 * name, the email, the password twice, a phone and a birth date, with a newsletter box left
 * unticked; "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "canvaschamp-signup",
  name: "CanvasChamp",
  startUrl: "https://www.canvaschamp.com/customer/register",
  allowedDomains: ["canvaschamp.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = 'form:has(input[name="confirmpassword"])';
    await ctx.cdp.waitFor(`${form} input[name="confirmpassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
