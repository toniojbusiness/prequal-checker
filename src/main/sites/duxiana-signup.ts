import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * DUXIANA (DUX beds and furniture, US showrooms and online), on its own site: its register page
 * asks the first and last name, the email, the password twice, the first address line and the ZIP,
 * beside a subscribe box (unticked); "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "duxiana-signup",
  name: "DUXIANA",
  startUrl: "https://www.duxiana.com/register/",
  allowedDomains: ["duxiana.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirm_password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
