import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** CanaKit (Raspberry Pi kits and electronics), on its own site: its registration page asks the name, email and password twice; "Register" creates the account. */
export default {
  kind: "signup",
  id: "canakit-signup",
  name: "CanaKit",
  startUrl: "https://www.canakit.com/Common/System/Register.aspx",
  allowedDomains: ["canakit.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
