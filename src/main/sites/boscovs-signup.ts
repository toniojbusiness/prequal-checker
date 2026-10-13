import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Boscov's (department store), on Kibo Commerce: its sign-up page takes first and last name, email
 * and the password twice; "Sign Up" makes the account. The header's quick sign-up panels are never
 * filled.
 */
export default {
  kind: "signup",
  id: "boscovs-signup",
  name: "Boscov's",
  startUrl: "https://www.boscovs.com/user/signup",
  allowedDomains: ["boscovs.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = "form.mz-signup-page";
    await ctx.cdp.waitFor(`${form} input#signup-confirmpassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
