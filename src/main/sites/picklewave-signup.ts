import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PickleWave (pro pickleball stats, replays and results), on its own Rails site: the sign-up form
 * asks the full name, email and a password, and the required terms box (ticked); "Sign up" creates
 * the free account and emails a link to activate it. Its button also holds hidden spinner and "Submit" words, so it is matched from
 * its start.
 */
export default {
  kind: "signup",
  id: "picklewave-signup",
  name: "PickleWave",
  startUrl: "https://www.picklewave.com/users/sign_up",
  allowedDomains: ["picklewave.com"],
  category: "entertainment",
  emailed: { from: ["picklewave.com"], link: "picklewave.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="user[password]"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up\b/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
