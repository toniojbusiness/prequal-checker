import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Rollerblade (inline skates), on its own US store: its login page holds the login form and, beside it, the register form (email, password twice, name, address and an optional phone, with a newsletter box left unticked), the form with a surname box; "Submit" creates the account. */
export default {
  kind: "signup",
  id: "rollerblade-signup",
  name: "Rollerblade",
  startUrl: "https://www.rollerblade.com/usa/en/hs_login?back=usa/en/hs_account",
  allowedDomains: ["rollerblade.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="surname" i], input[id*="surname" i], input[name*="last" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
