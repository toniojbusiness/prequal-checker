import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Fortunoff Backyard Store's BigCommerce store: email, password twice, name, phone and address;
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "fortunoffbys-signup",
  name: "Fortunoff Backyard Store",
  startUrl: "https://fortunoffbys.com/login.php?action=create_account",
  allowedDomains: ["fortunoffbys.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[action*="save_new_account"] input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form[action*="save_new_account"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
