import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Professional Products & More (PP&M, salon and beauty supplies, San Diego), on Zen Cart: its
 * create-account page asks the terms box (ticked), first and last name, a phone (no code is
 * texted), the email twice, an HTML or text email format (left as it is) and the password twice;
 * the address waits for the first order. Its "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "proproductsandmore-signup",
  name: "Professional Products & More",
  startUrl: "https://proproductsandmore.com/index.php?main_page=create_account",
  allowedDomains: ["proproductsandmore.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = 'form[name="create_account"]';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
